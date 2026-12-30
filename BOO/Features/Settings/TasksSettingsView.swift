import SwiftUI

struct TasksSettingsView: View {
    @EnvironmentObject var taskService: TaskService
    @AppStorage("boo.showCompletedTasks") private var showCompleted = true
    @State private var confirmClear = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Tasks").font(.largeTitle.bold())
            Form {
                Section {
                    Toggle("Keep completed tasks in the list", isOn: $showCompleted)
                        .onChange(of: showCompleted) { _, _ in taskService.refresh() }
                    Text("Completed tasks stay where they were, struck through, with a small delete button. Turn this off to hide them as soon as they’re checked.")
                        .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
                } header: { Text("Completed tasks") }
                Section {
                    Button("Delete all completed tasks…", role: .destructive) { confirmClear = true }
                        .disabled(!taskService.tasks.contains(where: \.isCompleted))
                } footer: {
                    Text("The notch shows about four tasks; add as many as you like and scroll for the rest. Click a title to edit it; only ▶ starts a focus session, one task at a time.")
                }
            }
            .formStyle(.grouped)
            .scrollDisabled(true)
        }
        .confirmationDialog("Delete every completed task?", isPresented: $confirmClear) {
            Button("Delete completed", role: .destructive) { taskService.clearCompleted() }
        } message: { Text("They still count as fed in your Buddy Pass and Insights. This can’t be undone.") }
    }
}
