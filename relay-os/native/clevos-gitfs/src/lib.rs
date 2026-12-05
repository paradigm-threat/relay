//! clevos GitFS — read-only view of a git repository.
//!
//! ```text
//! <mount>/HEAD/…             tree of the commit HEAD points at
//! <mount>/branches/<name>/…  tree of each local branch
//! <mount>/tags/<name>/…      tree of each tag that peels to a commit
//! ```
//!
//! Ref names containing `/` are shown with `%2F` (and `%` as `%25`) so every ref is one directory.
//! Writes go to the working tree, never through the mount.

use std::collections::HashMap;
use std::ffi::OsStr;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::mpsc::Sender;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use fuser::{
    Errno, FileAttr, FileHandle, FileType, Filesystem, Generation, INodeNo, LockOwner, OpenFlags,
    ReplyAttr, ReplyData, ReplyDirectory, ReplyEntry, Request,
};
use git2::{BranchType, Commit, ObjectType, Oid, Repository};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum RefKind {
    Branches,
    Tags,
}

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Node {
    Root,
    Refs(RefKind),
    Tree { oid: Oid, time: i64 },
    Blob { oid: Oid, time: i64, exec: bool },
    Link { oid: Oid, time: i64 },
}

impl Node {
    pub fn is_dir(&self) -> bool {
        matches!(self, Node::Root | Node::Refs(_) | Node::Tree { .. })
    }

    /// Root and ref listings move with new commits; everything below is content-addressed.
    fn is_mutable(&self) -> bool {
        matches!(self, Node::Root | Node::Refs(_))
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Entry {
    pub name: String,
    pub node: Node,
}

pub fn encode_ref(name: &str) -> String {
    name.replace('%', "%25").replace('/', "%2F")
}

pub fn decode_ref(name: &str) -> String {
    name.replace("%2F", "/").replace("%25", "%")
}

/// Git object access shared by the FUSE adapter and the `--ls` / `--cat` CLI.
pub struct GitView {
    repo: Mutex<Repository>,
    /// Set when opened on a subdirectory of a work tree (a tip inside a monorepo): every ref shows
    /// only that subtree, and refs that lack it are hidden.
    prefix: Option<PathBuf>,
}

impl GitView {
    pub fn open(path: &Path) -> Result<Self, git2::Error> {
        let repo = Repository::discover(path)?;
        let prefix = match (repo.workdir().and_then(|w| w.canonicalize().ok()), path.canonicalize().ok()) {
            (Some(work), Some(path)) => path.strip_prefix(&work).ok().map(Path::to_path_buf),
            _ => None,
        }
        .filter(|p| !p.as_os_str().is_empty());
        Ok(Self { repo: Mutex::new(repo), prefix })
    }

    fn commit_node(&self, c: &Commit<'_>) -> Option<Node> {
        let time = c.time().seconds();
        let oid = match &self.prefix {
            None => c.tree_id(),
            Some(p) => {
                let e = c.tree().ok()?.get_path(p).ok()?;
                (e.kind() == Some(ObjectType::Tree)).then(|| e.id())?
            }
        };
        Some(Node::Tree { oid, time })
    }

    fn with_repo<T>(&self, f: impl FnOnce(&Repository) -> Result<T, git2::Error>) -> Result<T, git2::Error> {
        let repo = self.repo.lock().unwrap_or_else(|e| e.into_inner());
        f(&repo)
    }

    pub fn children(&self, node: &Node) -> Result<Vec<Entry>, git2::Error> {
        self.with_repo(|repo| match node {
            Node::Root => {
                let mut out = Vec::new();
                if let Some(node) = repo.head().and_then(|h| h.peel_to_commit()).ok().and_then(|c| self.commit_node(&c)) {
                    out.push(Entry { name: "HEAD".into(), node });
                }
                out.push(Entry { name: "branches".into(), node: Node::Refs(RefKind::Branches) });
                out.push(Entry { name: "tags".into(), node: Node::Refs(RefKind::Tags) });
                Ok(out)
            }
            Node::Refs(RefKind::Branches) => {
                let mut out = Vec::new();
                for b in repo.branches(Some(BranchType::Local))? {
                    let (b, _) = b?;
                    let name = b.name()?.map(str::to_owned);
                    let node = b.get().peel_to_commit().ok().and_then(|c| self.commit_node(&c));
                    if let (Some(name), Some(node)) = (name, node) {
                        out.push(Entry { name: encode_ref(&name), node });
                    }
                }
                Ok(out)
            }
            Node::Refs(RefKind::Tags) => {
                let mut out = Vec::new();
                for name in repo.tag_names(None)?.iter().flatten() {
                    let node = repo
                        .find_reference(&format!("refs/tags/{name}"))
                        .and_then(|r| r.peel_to_commit())
                        .ok()
                        .and_then(|c| self.commit_node(&c));
                    if let Some(node) = node {
                        out.push(Entry { name: encode_ref(name), node });
                    }
                }
                Ok(out)
            }
            Node::Tree { oid, time } => {
                let tree = repo.find_tree(*oid)?;
                Ok(tree
                    .iter()
                    .filter_map(|e| {
                        let node = tree_entry_node(e.kind()?, e.filemode(), e.id(), *time)?;
                        Some(Entry { name: e.name()?.to_owned(), node })
                    })
                    .collect())
            }
            Node::Blob { .. } | Node::Link { .. } => Ok(Vec::new()),
        })
    }

    pub fn child(&self, node: &Node, name: &str) -> Result<Option<Node>, git2::Error> {
        if let Node::Tree { oid, time } = node {
            return self.with_repo(|repo| {
                let tree = repo.find_tree(*oid)?;
                Ok(tree
                    .get_name(name)
                    .and_then(|e| tree_entry_node(e.kind()?, e.filemode(), e.id(), *time)))
            });
        }
        Ok(self.children(node)?.into_iter().find(|e| e.name == name).map(|e| e.node))
    }

    /// Resolve a `/`-separated path relative to the mount root (`""` is the root).
    pub fn resolve(&self, path: &str) -> Result<Option<Node>, git2::Error> {
        let mut node = Node::Root;
        for part in path.split('/').filter(|p| !p.is_empty()) {
            match self.child(&node, part)? {
                Some(n) => node = n,
                None => return Ok(None),
            }
        }
        Ok(Some(node))
    }

    pub fn size(&self, node: &Node) -> Result<u64, git2::Error> {
        match node {
            Node::Blob { oid, .. } | Node::Link { oid, .. } => {
                self.with_repo(|repo| Ok(repo.find_blob(*oid)?.size() as u64))
            }
            _ => Ok(0),
        }
    }

    pub fn read(&self, node: &Node, offset: u64, size: u32) -> Result<Vec<u8>, git2::Error> {
        match node {
            Node::Blob { oid, .. } | Node::Link { oid, .. } => self.with_repo(|repo| {
                let blob = repo.find_blob(*oid)?;
                let data = blob.content();
                let start = (offset as usize).min(data.len());
                let end = start.saturating_add(size as usize).min(data.len());
                Ok(data[start..end].to_vec())
            }),
            _ => Err(git2::Error::from_str("not a file")),
        }
    }
}

/// Submodule entries (gitlinks) are skipped: their commits live in another repository.
fn tree_entry_node(kind: ObjectType, mode: i32, oid: Oid, time: i64) -> Option<Node> {
    match kind {
        ObjectType::Tree => Some(Node::Tree { oid, time }),
        ObjectType::Blob if mode == 0o120000 => Some(Node::Link { oid, time }),
        ObjectType::Blob => Some(Node::Blob { oid, time, exec: mode & 0o111 != 0 }),
        _ => None,
    }
}

const MUTABLE_TTL: Duration = Duration::from_secs(1);
const CONTENT_TTL: Duration = Duration::from_secs(60);

#[derive(Default)]
struct Inodes {
    nodes: Vec<Node>,
    by_node: HashMap<Node, u64>,
}

impl Inodes {
    fn ino(&mut self, node: &Node) -> u64 {
        if let Some(&ino) = self.by_node.get(node) {
            return ino;
        }
        self.nodes.push(node.clone());
        let ino = self.nodes.len() as u64;
        self.by_node.insert(node.clone(), ino);
        ino
    }

    fn node(&self, ino: u64) -> Option<Node> {
        self.nodes.get((ino as usize).checked_sub(1)?).cloned()
    }
}

/// FUSE adapter over [`GitView`]. Identical trees/blobs share one inode.
pub struct GitFs {
    view: GitView,
    inodes: Mutex<Inodes>,
    uid: u32,
    gid: u32,
    mounted: SystemTime,
    on_destroy: Option<Sender<()>>,
}

impl GitFs {
    pub fn new(repo: &Path, on_destroy: Option<Sender<()>>) -> Result<Self, git2::Error> {
        let view = GitView::open(repo)?;
        let (uid, gid) = std::fs::metadata(repo).map(|m| (m.uid(), m.gid())).unwrap_or((0, 0));
        let mut inodes = Inodes::default();
        inodes.ino(&Node::Root);
        Ok(Self { view, inodes: Mutex::new(inodes), uid, gid, mounted: SystemTime::now(), on_destroy })
    }

    fn inodes(&self) -> std::sync::MutexGuard<'_, Inodes> {
        self.inodes.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn node(&self, ino: INodeNo) -> Option<Node> {
        self.inodes().node(u64::from(ino))
    }

    fn attr(&self, ino: u64, node: &Node) -> Result<FileAttr, Errno> {
        let at = |t: i64| UNIX_EPOCH + Duration::from_secs(t.max(0) as u64);
        let (kind, perm, time) = match node {
            Node::Root | Node::Refs(_) => (FileType::Directory, 0o555, self.mounted),
            Node::Tree { time, .. } => (FileType::Directory, 0o555, at(*time)),
            Node::Blob { time, exec, .. } => (FileType::RegularFile, if *exec { 0o555 } else { 0o444 }, at(*time)),
            Node::Link { time, .. } => (FileType::Symlink, 0o777, at(*time)),
        };
        let size = self.view.size(node).map_err(|_| Errno::EIO)?;
        Ok(FileAttr {
            ino: INodeNo(ino),
            size,
            blocks: size.div_ceil(512),
            atime: time,
            mtime: time,
            ctime: time,
            crtime: time,
            kind,
            perm,
            nlink: if node.is_dir() { 2 } else { 1 },
            uid: self.uid,
            gid: self.gid,
            rdev: 0,
            flags: 0,
            blksize: 4096,
        })
    }
}

fn file_type(node: &Node) -> FileType {
    match node {
        Node::Blob { .. } => FileType::RegularFile,
        Node::Link { .. } => FileType::Symlink,
        _ => FileType::Directory,
    }
}

impl Filesystem for GitFs {
    fn destroy(&mut self) {
        if let Some(tx) = self.on_destroy.take() {
            let _ = tx.send(());
        }
    }

    fn lookup(&self, _req: &Request, parent: INodeNo, name: &OsStr, reply: ReplyEntry) {
        let (Some(parent), Some(name)) = (self.node(parent), name.to_str()) else {
            return reply.error(Errno::ENOENT);
        };
        match self.view.child(&parent, name) {
            Ok(Some(node)) => {
                let ino = self.inodes().ino(&node);
                let ttl = if parent.is_mutable() { MUTABLE_TTL } else { CONTENT_TTL };
                match self.attr(ino, &node) {
                    Ok(attr) => reply.entry(&ttl, &attr, Generation(0)),
                    Err(e) => reply.error(e),
                }
            }
            Ok(None) => reply.error(Errno::ENOENT),
            Err(_) => reply.error(Errno::EIO),
        }
    }

    fn getattr(&self, _req: &Request, ino: INodeNo, _fh: Option<FileHandle>, reply: ReplyAttr) {
        let Some(node) = self.node(ino) else {
            return reply.error(Errno::ENOENT);
        };
        let ttl = if node.is_mutable() { MUTABLE_TTL } else { CONTENT_TTL };
        match self.attr(u64::from(ino), &node) {
            Ok(attr) => reply.attr(&ttl, &attr),
            Err(e) => reply.error(e),
        }
    }

    fn readlink(&self, _req: &Request, ino: INodeNo, reply: ReplyData) {
        match self.node(ino) {
            Some(node @ Node::Link { .. }) => match self.view.read(&node, 0, u32::MAX) {
                Ok(target) => reply.data(&target),
                Err(_) => reply.error(Errno::EIO),
            },
            Some(_) => reply.error(Errno::EINVAL),
            None => reply.error(Errno::ENOENT),
        }
    }

    fn read(
        &self,
        _req: &Request,
        ino: INodeNo,
        _fh: FileHandle,
        offset: u64,
        size: u32,
        _flags: OpenFlags,
        _lock_owner: Option<LockOwner>,
        reply: ReplyData,
    ) {
        match self.node(ino) {
            Some(node @ Node::Blob { .. }) => match self.view.read(&node, offset, size) {
                Ok(data) => reply.data(&data),
                Err(_) => reply.error(Errno::EIO),
            },
            Some(_) => reply.error(Errno::EISDIR),
            None => reply.error(Errno::ENOENT),
        }
    }

    fn readdir(&self, _req: &Request, ino: INodeNo, _fh: FileHandle, offset: u64, mut reply: ReplyDirectory) {
        let Some(node) = self.node(ino) else {
            return reply.error(Errno::ENOENT);
        };
        if !node.is_dir() {
            return reply.error(Errno::ENOTDIR);
        }
        let children = match self.view.children(&node) {
            Ok(c) => c,
            Err(_) => return reply.error(Errno::EIO),
        };
        let mut entries = vec![(ino, FileType::Directory, ".".to_string()), (ino, FileType::Directory, "..".to_string())];
        {
            let mut inodes = self.inodes();
            for e in children {
                entries.push((INodeNo(inodes.ino(&e.node)), file_type(&e.node), e.name));
            }
        }
        for (i, (ino, kind, name)) in entries.into_iter().enumerate().skip(offset as usize) {
            if reply.add(ino, (i + 1) as u64, kind, name) {
                break;
            }
        }
        reply.ok();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use git2::Signature;

    fn commit(repo: &Repository, files: &[(&str, &[u8], i32)], parent: Option<Oid>, refname: &str) -> Oid {
        let mut index = git2::Index::new().unwrap();
        for (path, data, mode) in files {
            let oid = repo.blob(data).unwrap();
            let mut entry = git2::IndexEntry {
                ctime: git2::IndexTime::new(0, 0),
                mtime: git2::IndexTime::new(0, 0),
                dev: 0,
                ino: 0,
                mode: *mode as u32,
                uid: 0,
                gid: 0,
                file_size: data.len() as u32,
                id: oid,
                flags: 0,
                flags_extended: 0,
                path: path.as_bytes().to_vec(),
            };
            entry.flags = (path.len() as u16) & 0xfff;
            index.add(&entry).unwrap();
        }
        let tree = repo.find_tree(index.write_tree_to(repo).unwrap()).unwrap();
        let sig = Signature::new("t", "t@example.invalid", &git2::Time::new(1_700_000_000, 0)).unwrap();
        let parents: Vec<Commit> = parent.into_iter().map(|p| repo.find_commit(p).unwrap()).collect();
        let refs: Vec<&Commit> = parents.iter().collect();
        repo.commit(Some(refname), &sig, &sig, "msg", &tree, &refs).unwrap()
    }

    fn fixture() -> (tempfile::TempDir, GitView) {
        let td = tempfile::tempdir().unwrap();
        let repo = Repository::init(td.path()).unwrap();
        let first = commit(
            &repo,
            &[
                ("README.md", b"# hi\n", 0o100644),
                ("hooks/client/get-client.jsx", b"export default 1\n", 0o100644),
                ("run.sh", b"#!/bin/sh\n", 0o100755),
                ("latest", b"README.md", 0o120000),
            ],
            None,
            "HEAD",
        );
        let c = repo.find_commit(first).unwrap();
        repo.branch("feature/x", &c, false).unwrap();
        repo.tag_lightweight("v1", c.as_object(), false).unwrap();
        commit(&repo, &[("README.md", b"# v2\n", 0o100644)], Some(first), "HEAD");
        drop(c);
        let view = GitView::open(td.path()).unwrap();
        (td, view)
    }

    fn names(view: &GitView, path: &str) -> Vec<String> {
        let node = view.resolve(path).unwrap().expect(path);
        let mut n: Vec<String> = view.children(&node).unwrap().into_iter().map(|e| e.name).collect();
        n.sort();
        n
    }

    fn cat(view: &GitView, path: &str) -> String {
        let node = view.resolve(path).unwrap().expect(path);
        String::from_utf8(view.read(&node, 0, u32::MAX).unwrap()).unwrap()
    }

    #[test]
    fn root_lists_head_branches_and_tags() {
        let (_td, view) = fixture();
        assert_eq!(names(&view, ""), ["HEAD", "branches", "tags"]);
        assert!(names(&view, "branches").contains(&"feature%2Fx".to_string()));
        assert_eq!(names(&view, "tags"), ["v1"]);
    }

    #[test]
    fn head_follows_latest_commit_while_refs_keep_their_own_trees() {
        let (_td, view) = fixture();
        assert_eq!(cat(&view, "HEAD/README.md"), "# v2\n");
        assert_eq!(names(&view, "HEAD"), ["README.md"]);
        assert_eq!(cat(&view, "tags/v1/README.md"), "# hi\n");
        assert_eq!(cat(&view, "branches/feature%2Fx/hooks/client/get-client.jsx"), "export default 1\n");
    }

    #[test]
    fn modes_map_to_exec_and_symlink_nodes() {
        let (_td, view) = fixture();
        assert!(matches!(view.resolve("tags/v1/run.sh").unwrap(), Some(Node::Blob { exec: true, .. })));
        assert!(matches!(view.resolve("tags/v1/README.md").unwrap(), Some(Node::Blob { exec: false, .. })));
        let link = view.resolve("tags/v1/latest").unwrap().unwrap();
        assert!(matches!(link, Node::Link { .. }));
        assert_eq!(view.read(&link, 0, 64).unwrap(), b"README.md");
        assert_eq!(view.resolve("tags/v1/missing").unwrap(), None);
    }

    #[test]
    fn subdirectory_open_scopes_every_ref_to_that_subtree() {
        let (td, _) = fixture();
        std::fs::create_dir_all(td.path().join("hooks")).unwrap();
        let view = GitView::open(&td.path().join("hooks")).unwrap();
        assert_eq!(names(&view, ""), ["branches", "tags"], "HEAD commit has no hooks/ so it is hidden");
        assert_eq!(names(&view, "tags/v1"), ["client"]);
        assert_eq!(cat(&view, "branches/feature%2Fx/client/get-client.jsx"), "export default 1\n");
    }

    #[test]
    fn partial_reads_respect_offset_and_size() {
        let (_td, view) = fixture();
        let node = view.resolve("tags/v1/hooks/client/get-client.jsx").unwrap().unwrap();
        assert_eq!(view.read(&node, 7, 7).unwrap(), b"default");
        assert!(view.read(&node, 1000, 10).unwrap().is_empty());
        assert_eq!(view.size(&node).unwrap(), 17);
    }

    #[test]
    fn ref_names_roundtrip_through_encoding() {
        for n in ["main", "feature/x", "a%2Fb/c"] {
            assert_eq!(decode_ref(&encode_ref(n)), n);
            assert!(!encode_ref(n).contains('/'));
        }
    }
}
