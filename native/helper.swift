// tkb-helper — small native companion for Tarkika Board. Runs on this Mac only, no network.
//   tkb-helper ocr <image.png>                     → handwriting/text recognition (Apple Vision, English)
//   tkb-helper pdf <file.pdf> <outDir> <dpi> <max>  → renders PDF pages to PNG files (PDFKit)
// Prints one JSON object on stdout. Exit code 0 = success, 1 = error (JSON has "error").
import Foundation
import Vision
import PDFKit
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

func emit(_ obj: [String: Any], code: Int32 = 0) -> Never {
    let data = (try? JSONSerialization.data(withJSONObject: obj, options: [])) ?? Data("{\"error\":\"json\"}".utf8)
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data("\n".utf8))
    exit(code)
}

func fail(_ msg: String) -> Never { emit(["error": msg], code: 1) }

func loadImage(_ path: String) -> CGImage? {
    guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

let aiWords = [
    "AI", "LLM", "LLMs", "GPT", "GPT-4", "GPT-4o", "RAG", "MCP", "API", "APIs", "JSON", "SQL", "GPU", "GPUs", "CPU", "TPU", "NLP", "CNN", "RNN", "LSTM",
    "BERT", "ReLU", "GELU", "softmax", "sigmoid", "tanh", "argmax", "logits", "logit", "embedding", "embeddings", "tokenizer", "tokenizers", "tokens", "token",
    "transformer", "transformers", "attention", "self-attention", "encoder", "decoder", "backprop", "backpropagation", "gradient", "gradients", "optimizer",
    "Adam", "SGD", "epoch", "epochs", "dropout", "overfitting", "underfitting", "hyperparameter", "hyperparameters", "inference", "finetune", "fine-tune",
    "fine-tuning", "LoRA", "QLoRA", "quantization", "pretraining", "pretrained", "prompt", "prompts", "prompting", "chatbot", "agent", "agents", "agentic",
    "multimodal", "vector", "vectors", "embeddings", "chunking", "chunk", "chunks", "reranker", "reranking", "retriever", "retrieval", "BM25", "HNSW",
    "cosine", "dataset", "datasets", "eval", "evals", "benchmark", "hallucination", "hallucinations", "guardrails", "Tarkika", "Sridhar", "OpenAI",
    "Anthropic", "Claude", "Gemini", "Llama", "Mistral", "PyTorch", "TensorFlow", "NumPy", "pandas", "Python", "JavaScript", "LangChain", "LlamaIndex",
    "Hugging", "HuggingFace", "Q", "K", "V", "QKV", "MLP", "KV", "cache",
    "mechanism", "mechanisms", "positional", "normalization", "residual", "feedforward", "multihead", "causal", "masked", "autoregressive", "corpus", "vocabulary", "perplexity", "decoding", "semantic", "lexical", "grounding",
]

func recognize(_ path: String, _ flags: [String] = []) -> [String: Any] {
    guard let image = loadImage(path) else { return ["error": "Could not read image"] }
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["en-US"]
    request.usesLanguageCorrection = true
    request.minimumTextHeight = 0
    // Words an AI teacher writes that general English correction would otherwise "fix".
    if !flags.contains("--no-custom") { request.customWords = aiWords }
    if flags.contains("--no-correction") { request.usesLanguageCorrection = false }
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    do { try handler.perform([request]) } catch { return ["error": "Recognition failed: \(error.localizedDescription)"] }
    var lines: [[String: Any]] = []
    for obs in request.results ?? [] {
        let cands = obs.topCandidates(3)
        guard let best = cands.first else { continue }
        let b = obs.boundingBox // normalized, origin bottom-left
        lines.append([
            "text": best.string,
            "confidence": best.confidence,
            "alternatives": cands.dropFirst().map { $0.string },
            "box": [b.minX, 1 - b.maxY, b.width, b.height], // top-left origin
        ])
    }
    // Reading order: top to bottom, then left to right.
    lines.sort { a, b in
        let ay = (a["box"] as! [CGFloat])[1], by = (b["box"] as! [CGFloat])[1]
        if abs(ay - by) > 0.02 { return ay < by }
        return (a["box"] as! [CGFloat])[0] < (b["box"] as! [CGFloat])[0]
    }
    return ["lines": lines]
}

func ocr(_ path: String, _ flags: [String] = []) -> Never {
    let r = recognize(path, flags)
    emit(r, code: r["error"] == nil ? 0 : 1)
}

/// Long-running mode: one JSON request per line on stdin ({"id":1,"cmd":"ocr","path":"..."}),
/// one JSON answer per line on stdout. Keeps Apple's recogniser loaded, so each reading is fast.
func serve() -> Never {
    setvbuf(stdout, nil, _IOLBF, 0)
    while let line = readLine() {
        guard let data = line.data(using: .utf8),
              let req = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
        let id = req["id"] ?? 0
        var res: [String: Any]
        if (req["cmd"] as? String) == "ocr", let p = req["path"] as? String {
            res = recognize(p)
        } else {
            res = ["error": "unknown request"]
        }
        res["id"] = id
        if let out = try? JSONSerialization.data(withJSONObject: res, options: []) {
            FileHandle.standardOutput.write(out)
            FileHandle.standardOutput.write(Data("\n".utf8))
        }
    }
    exit(0)
}

func renderPdf(_ path: String, _ outDir: String, _ dpi: CGFloat, _ maxPages: Int) -> Never {
    guard let doc = PDFDocument(url: URL(fileURLWithPath: path)) else { fail("Could not open the PDF (is it password-protected?)") }
    if doc.isLocked { fail("The PDF is password-protected") }
    try? FileManager.default.createDirectory(atPath: outDir, withIntermediateDirectories: true)
    let scale = dpi / 72.0
    var pages: [[String: Any]] = []
    let count = min(doc.pageCount, maxPages)
    for i in 0..<count {
        guard let page = doc.page(at: i) else { continue }
        let box = page.bounds(for: .cropBox)
        let rot = page.rotation % 180 != 0
        let pw = rot ? box.height : box.width, ph = rot ? box.width : box.height
        let w = Int((pw * scale).rounded()), h = Int((ph * scale).rounded())
        guard w > 0, h > 0, w * h < 120_000_000,
              let ctx = CGContext(data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)
        else { continue }
        ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
        ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
        ctx.scaleBy(x: scale, y: scale)
        page.draw(with: .cropBox, to: ctx)
        guard let img = ctx.makeImage() else { continue }
        let file = String(format: "page-%04d.png", i + 1)
        let url = URL(fileURLWithPath: outDir).appendingPathComponent(file)
        guard let dest = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else { continue }
        CGImageDestinationAddImage(dest, img, nil)
        CGImageDestinationFinalize(dest)
        pages.append(["file": file, "width": w, "height": h, "pointWidth": pw, "pointHeight": ph])
    }
    emit(["pages": pages, "total": doc.pageCount])
}

let args = CommandLine.arguments
guard args.count >= 2 else { fail("usage: tkb-helper ocr <png> | pdf <file> <outDir> <dpi> <maxPages>") }
switch args[1] {
case "ocr" where args.count >= 3:
    ocr(args[2], Array(args.dropFirst(3)))
case "pdf" where args.count == 6:
    renderPdf(args[2], args[3], CGFloat(Double(args[4]) ?? 144), Int(args[5]) ?? 300)
case "serve":
    serve()
case "version":
    emit(["version": 1])
default:
    fail("unknown command")
}
