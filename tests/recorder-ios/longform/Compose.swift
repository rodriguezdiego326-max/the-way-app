import Foundation
import AVFoundation

let folder = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let composition = AVMutableComposition()
let track = composition.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
let zero = CMTime.zero
func time(_ seconds: Double) -> CMTime { CMTime(seconds: seconds, preferredTimescale: 48000) }
let silence = AVURLAsset(url: folder.appendingPathComponent("silence.wav"))
try track.insertTimeRange(CMTimeRange(start: zero, duration: time(390)), of: silence.tracks(withMediaType: .audio)[0], at: zero)
for (name, start, limit) in [("opening", 0.0, 356.0), ("seam", 357.1, 5.8), ("closing", 363.1, 26.8)] {
    let asset = AVURLAsset(url: folder.appendingPathComponent(name + ".aiff"))
    precondition(asset.duration.seconds > 1 && asset.duration.seconds <= limit)
    let voice = composition.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
    try voice.insertTimeRange(CMTimeRange(start: zero, duration: asset.duration), of: asset.tracks(withMediaType: .audio)[0], at: time(start))
}
let export = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetAppleM4A)!
export.outputURL = folder.appendingPathComponent("source.m4a")
export.outputFileType = .m4a
let done = DispatchSemaphore(value: 0)
export.exportAsynchronously { done.signal() }
done.wait()
precondition(export.status == .completed)
let duration = AVURLAsset(url: export.outputURL!).duration.seconds
precondition(abs(duration - 390) <= 0.05)
