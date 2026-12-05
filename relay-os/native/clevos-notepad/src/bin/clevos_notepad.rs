//! Native OS Notepad window (egui/eframe) — Phase 11.

use clevos_notepad::NotepadBuffer;
use eframe::egui;

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([720.0, 520.0])
            .with_title("clevos Notepad"),
        ..Default::default()
    };
    eframe::run_native(
        "clevos Notepad",
        options,
        Box::new(|_cc| Ok(Box::new(NotepadApp::default()))),
    )
}

struct NotepadApp {
    buffer: NotepadBuffer,
    status: String,
}

impl Default for NotepadApp {
    fn default() -> Self {
        Self {
            buffer: NotepadBuffer::new(),
            status: "Ready".into(),
        }
    }
}

impl eframe::App for NotepadApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        egui::TopBottomPanel::top("toolbar").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.heading("Notepad");
                ui.separator();
                if ui.button("Undo").clicked() {
                    if self.buffer.undo() {
                        self.status = "Undo".into();
                    }
                }
                if ui.button("Redo").clicked() {
                    if self.buffer.redo() {
                        self.status = "Redo".into();
                    }
                }
                if ui.button("Clear").clicked() {
                    self.buffer.clear();
                    self.status = "Cleared".into();
                }
                if ui.button("Mark saved").clicked() {
                    self.buffer.mark_saved();
                    self.status = "Saved (session)".into();
                }
            });
        });

        egui::TopBottomPanel::bottom("status").show(ctx, |ui| {
            ui.horizontal(|ui| {
                ui.label(&self.status);
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(format!(
                        "{} chars · {} lines{}",
                        self.buffer.char_count(),
                        self.buffer.line_count(),
                        if self.buffer.is_dirty() { " · dirty" } else { "" }
                    ));
                });
            });
        });

        egui::CentralPanel::default().show(ctx, |ui| {
            let mut text = self.buffer.text().to_string();
            let response = ui.add_sized(
                ui.available_size(),
                egui::TextEdit::multiline(&mut text)
                    .code_editor()
                    .desired_width(f32::INFINITY),
            );
            if response.changed() {
                self.buffer.set_text(text);
                self.status = "Editing".into();
            }
        });
    }
}
