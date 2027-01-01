// mirror window <app>   where the app's window is, and whether the app is in front
// mirror read <picture> the lines of text in a picture, with their centres from 0 to 1
// Both print JSON, and exit with an error if they can't give an answer. A picture with no text gives [].
import AppKit
import Vision

func fail(_ message: String) -> Never {
  FileHandle.standardError.write(Data((message + "\n").utf8))
  exit(1)
}

func printJSON(_ value: Any) {
  guard let data = try? JSONSerialization.data(withJSONObject: value) else { fail("can't write JSON") }
  print(String(decoding: data, as: UTF8.self))
}

func window(of app: String) {
  let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
  let all = CGWindowListCopyWindowInfo(options, kCGNullWindowID) as? [[String: Any]] ?? []
  let found = all.compactMap { info -> (Int, CGRect)? in
    guard info[kCGWindowOwnerName as String] as? String == app,
      info[kCGWindowLayer as String] as? Int == 0,
      let id = info[kCGWindowNumber as String] as? Int,
      let bounds = info[kCGWindowBounds as String] as? NSDictionary,
      let frame = CGRect(dictionaryRepresentation: bounds),
      frame.width >= 100, frame.height >= 100
    else { return nil }
    return (id, frame)
  }
  guard found.count == 1, let (id, frame) = found.first else {
    fail(found.isEmpty ? "\(app) isn't open" : "\(app) has \(found.count) windows open")
  }
  printJSON([
    "id": id, "x": frame.minX, "y": frame.minY, "width": frame.width, "height": frame.height,
    "front": NSWorkspace.shared.frontmostApplication?.localizedName == app,
  ])
}

func read(_ path: String) {
  guard let image = NSImage(contentsOfFile: path),
    let picture = image.cgImage(forProposedRect: nil, context: nil, hints: nil)
  else { fail("can't open the picture") }
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  do { try VNImageRequestHandler(cgImage: picture).perform([request]) } catch { fail("can't read the picture: \(error)") }
  guard let results = request.results else { fail("the text reader gave no answer") }
  printJSON(results.compactMap { line -> [String: Any]? in
    guard let text = line.topCandidates(1).first?.string else { return nil }
    return ["text": text, "x": line.boundingBox.midX, "y": 1 - line.boundingBox.midY]
  })
}

let arguments = CommandLine.arguments
guard arguments.count == 3 else { fail("usage: mirror window <app> | mirror read <picture>") }
switch arguments[1] {
case "window": window(of: arguments[2])
case "read": read(arguments[2])
default: fail("unknown command: \(arguments[1])")
}
