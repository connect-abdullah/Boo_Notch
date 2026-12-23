import SwiftUI

struct NotepadCardView: View {
    @EnvironmentObject var notepad: NotepadService
    @State private var localText: String = ""
    @State private var didLoad = false
    @State private var revision = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("Notepad")
                    .font(.system(size: 12, weight: .bold))
                Spacer()
                Text(Date.now, format: .dateTime.month(.abbreviated).day().year())
                    .font(BOOTheme.pixelLabel)
            }
            .foregroundStyle(BOOTheme.ink)

            ZStack(alignment: .topLeading) {
                FocusableTextEditor(text: $localText, revision: revision)
                    .frame(minHeight: 120)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(Color.white.opacity(0.45))
                    .clipShape(RoundedRectangle(cornerRadius: 10))

                if localText.isEmpty {
                    Text("Write a note…")
                        .font(.system(size: 13))
                        .foregroundStyle(BOOTheme.inkTertiary)
                        .padding(.leading, 11) // text-container inset 6 + line-fragment padding 5
                        .padding(.top, 8)
                        .allowsHitTesting(false)
                }
            }

            Text("\(notepad.wordCount) words")
                .font(.system(size: 10, design: .monospaced))
                .foregroundStyle(BOOTheme.inkSecondary)
        }
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(RoundedRectangle(cornerRadius: BOOTheme.cardCorner).fill(BOOTheme.notepadCard))
        .onAppear {
            if !didLoad {
                localText = notepad.todayContent
                didLoad = true
            }
        }
        .onChange(of: localText) { _, newValue in
            if newValue != notepad.todayContent { notepad.save(newValue) }
        }
        .onChange(of: notepad.revision) { _, new in
            localText = notepad.todayContent
            revision = new // in the same update as the text, see FocusableTextEditor
        }
        .booDisableWritingTools()
    }
}
