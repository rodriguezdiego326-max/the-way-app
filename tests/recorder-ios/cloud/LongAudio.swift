
let folder = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let fixture = FileManager.default.fileExists(atPath: "sermon.aiff") ? "sermon.aiff" : "sample.m4a"
let sample = AVURLAsset(url: folder.appendingPathComponent(fixture))
let source = AVMutableComposition()
let duration = CMTime(seconds: 390, preferredTimescale: 600)
precondition(sample.duration.seconds > 1)
while CMTimeCompare(source.duration, duration) < 0 {
    let length = CMTimeMinimum(sample.duration, CMTimeSubtract(duration, source.duration))
    try source.insertTimeRange(CMTimeRange(start: .zero, duration: length), of: sample, at: source.duration)
}
var parts: [TranscriptionExportedPart] = []
var index = 0
let step = SermonRecorderPlugin.transcriptionPartSeconds
for start in stride(from: 0.0, to: duration.seconds, by: step) {
    try SermonRecorderPlugin.exportBoundedParts(asset: source, nominalStart: start,
        nominalEnd: min(start + step, duration.seconds), durationSeconds: duration.seconds,
        folder: folder, index: &index, parts: &parts)
}
precondition(parts.count == 2 && parts[0].endMs - parts[1].startMs == 6000)
for part in parts {
    let seconds = AVURLAsset(url: part.localURL).duration.seconds
    precondition(abs(seconds - Double(part.endMs - part.startMs) / 1000) < 0.5)
}
