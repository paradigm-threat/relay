//! Native OS Inbox window (egui/eframe) — thin status shell; full UI is web CE.

use clevos_inbox::{InboxMessage, InboxState, StatusFilter};
use eframe::egui;

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([720.0, 480.0])
            .with_title("clevos Inbox"),
        ..Default::default()
    };
    eframe::run_native(
        "clevos Inbox",
        options,
        Box::new(|_cc| Ok(Box::new(InboxApp::default()))),
    )
}

struct InboxApp {
    state: InboxState,
    status: String,
}

impl Default for InboxApp {
    fn default() -> Self {
        let mut state = InboxState::new();
        state.set_messages(vec![InboxMessage {
            id: "demo".into(),
            subject: "Open the web Inbox app for live mail".into(),
            from: "clevos".into(),
            unread: true,
            ..Default::default()
        }]);
        Self {
            state,
            status: "Demo list · connect via <clevos-inbox> / MCP".into(),
        }
    }
}

impl eframe::App for InboxApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        egui::TopBottomPanel::top("toolbar").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.heading("Inbox");
                ui.separator();
                if ui
                    .selectable_label(
                        self.state.status_filter() == StatusFilter::All,
                        "All",
                    )
                    .clicked()
                {
                    self.state.set_status_filter(StatusFilter::All);
                }
                if ui
                    .selectable_label(
                        self.state.status_filter() == StatusFilter::Unread,
                        "Unread",
                    )
                    .clicked()
                {
                    self.state.set_status_filter(StatusFilter::Unread);
                }
                ui.separator();
                ui.label(format!("{} unread", self.state.unread_count()));
            });
        });

        egui::TopBottomPanel::bottom("status").show(ctx, |ui| {
            ui.label(&self.status);
            ui.label(self.state.status_line());
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            egui::ScrollArea::vertical().show(ui, |ui| {
                let rows: Vec<(String, String, bool, String)> = self
                    .state
                    .filtered()
                    .into_iter()
                    .map(|m| (m.id.clone(), m.subject.clone(), m.unread, m.from.clone()))
                    .collect();
                for (id, subject, unread, from) in rows {
                    let label = format!("{}{} — {}", if unread { "● " } else { "  " }, subject, from);
                    if ui.button(label).clicked() {
                        self.state.set_selected_id(Some(id.clone()));
                        self.status = format!("Selected {}", id);
                    }
                }
            });
        });
    }
}
