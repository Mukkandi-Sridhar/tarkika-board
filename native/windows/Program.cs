// tkb-helper.exe — small native companion for Tarkika Board on Windows. Runs on this PC only, no network.
// Speaks the same protocol as the macOS helper (native/helper.swift):
//   tkb-helper ink <request.json>   → handwriting recognition from pen strokes (Windows ink recogniser)
//   tkb-helper ocr <image.png>      → text recognition in an image (Windows.Media.Ocr; used only as a fallback)
//   tkb-helper serve                → one JSON request per line on stdin, one JSON answer per line on stdout
//   tkb-helper version
// An ink request is {"width":W,"height":H,"strokes":[[x,y,x,y,...],...],"path":"ink.png"} with points in the
// pixels of the W×H picture the app also renders (path, optional, is that picture: read with OCR if this PC
// has no handwriting recogniser). Answers are {"lines":[{text, confidence, alternatives, box:[x,y,w,h]}]}
// with the box normalised to the picture, origin top-left — exactly what the Mac helper returns.
using System.Numerics;
using System.Text;
using System.Text.Json.Nodes;
using Windows.Foundation;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage;
using Windows.Storage.Streams;
using Windows.UI.Input.Inking;

namespace TkbHelper;

internal record Word(string[] Candidates, Rect Box);

internal static class Program
{
    const string NotAvailable =
        "Handwriting reading is not available on this system: Windows has no English handwriting recogniser installed. " +
        "Add it in Settings › Time & language › Language & region › English › Language options › Handwriting.";

    static int Main(string[] args)
    {
        Console.InputEncoding = new UTF8Encoding(false);
        Console.OutputEncoding = new UTF8Encoding(false);
        if (args.Length < 1) return Emit(Error("usage: tkb-helper ink <request.json> | ocr <png> | serve | version"));
        try
        {
            switch (args[0])
            {
                case "ink" when args.Length >= 2:
                    return Emit(Ink(JsonNode.Parse(File.ReadAllText(args[1]))!.AsObject()));
                case "ocr" when args.Length >= 2:
                    return Emit(Ocr(args[1]));
                case "serve":
                    Serve();
                    return 0;
                case "version":
                    return Emit(new JsonObject { ["version"] = 1, ["ink"] = Recognizer() != null, ["ocr"] = OcrEngineFor() != null, ["recognizer"] = recognizerName });
                case "pdf":
                    return Emit(Error("PDF import is not available on Windows yet."));
                default:
                    return Emit(Error("unknown command"));
            }
        }
        catch (Exception e)
        {
            return Emit(Error($"Recognition failed: {e.Message}"));
        }
    }

    static JsonObject Error(string msg) => new() { ["error"] = msg };

    static int Emit(JsonObject obj)
    {
        Console.Out.Write(obj.ToJsonString() + "\n");
        Console.Out.Flush();
        return obj.ContainsKey("error") ? 1 : 0;
    }

    /// Long-running mode: keeps the recogniser loaded, so each reading is fast.
    static void Serve()
    {
        Recognizer(); // load it now, not on the first word written in class
        string? line;
        while ((line = Console.In.ReadLine()) != null)
        {
            JsonObject req;
            try { req = JsonNode.Parse(line)!.AsObject(); }
            catch { continue; }
            JsonObject res;
            try
            {
                var cmd = (string?)req["cmd"];
                res = cmd switch
                {
                    "ink" => Ink(req),
                    "ocr" when req["path"] is JsonNode p => Ocr((string)p!),
                    _ => Error("unknown request"),
                };
            }
            catch (Exception e)
            {
                res = Error($"Recognition failed: {e.Message}");
            }
            res["id"] = req["id"]?.DeepClone() ?? 0;
            Console.Out.Write(res.ToJsonString() + "\n");
            Console.Out.Flush();
        }
    }

    // ───────────── ink: the Windows handwriting recogniser, fed the real pen strokes ─────────────

    static InkRecognizerContainer? recognizer;
    static string? recognizerName;
    static bool recognizerTried;

    static InkRecognizerContainer? Recognizer()
    {
        if (recognizerTried) return recognizer;
        recognizerTried = true;
        try
        {
            var c = new InkRecognizerContainer();
            var all = c.GetRecognizers();
            if (all.Count == 0) return null;
            // English (US) first, then any English, then whatever this PC has.
            InkRecognizer pick = all.FirstOrDefault(r => r.Name.Contains("English") && (r.Name.Contains("(US)") || r.Name.Contains("United States")))
                ?? all.FirstOrDefault(r => r.Name.Contains("English"))
                ?? all[0];
            c.SetDefaultRecognizer(pick);
            recognizerName = pick.Name;
            recognizer = c;
        }
        catch
        {
            recognizer = null;
        }
        return recognizer;
    }

    static JsonObject Ink(JsonObject req)
    {
        double W = (double?)req["width"] ?? 0, H = (double?)req["height"] ?? 0;
        var path = (string?)req["path"];
        var rec = Recognizer();
        if (rec == null)
        {
            // No handwriting recogniser on this PC: read the picture instead, if there is one.
            if (path != null && File.Exists(path) && OcrEngineFor() != null) return Ocr(path);
            return Error(NotAvailable);
        }
        if (W <= 0 || H <= 0 || req["strokes"] is not JsonArray strokes) return Error("Bad ink request");

        var container = new InkStrokeContainer();
        var builder = new InkStrokeBuilder();
        builder.SetDefaultDrawingAttributes(new InkDrawingAttributes { Size = new Size(3, 3), FitToCurve = false, IgnorePressure = true });
        int added = 0;
        foreach (var st in strokes)
        {
            if (st is not JsonArray a || a.Count < 2) continue;
            var pts = new List<InkPoint>(a.Count / 2 + 1);
            for (int i = 0; i + 1 < a.Count; i += 2)
                pts.Add(new InkPoint(new Point((double)a[i]!, (double)a[i + 1]!), 0.5f));
            if (pts.Count == 1) pts.Add(new InkPoint(new Point(pts[0].Position.X + 0.5, pts[0].Position.Y), 0.5f)); // a dot
            container.AddStroke(builder.CreateStrokeFromInkPoints(pts, Matrix3x2.Identity));
            added++;
        }
        if (added == 0) return new JsonObject { ["lines"] = new JsonArray() };

        var results = rec.RecognizeAsync(container, InkRecognitionTarget.All).AsTask().GetAwaiter().GetResult();
        var words = new List<Word>();
        foreach (var r in results)
        {
            var cands = r.GetTextCandidates().Where(t => !string.IsNullOrWhiteSpace(t)).Select(t => t.Trim()).Distinct().ToArray();
            if (cands.Length > 0) words.Add(new Word(cands, r.BoundingRect));
        }
        return new JsonObject { ["lines"] = ToLines(words, W, H) };
    }

    /// The recogniser answers word by word; the app wants lines (like Apple Vision gives), top to bottom.
    static JsonArray ToLines(List<Word> words, double W, double H)
    {
        var lines = new List<List<Word>>();
        foreach (var w in words.OrderBy(w => w.Box.Y + w.Box.Height / 2))
        {
            var cy = w.Box.Y + w.Box.Height / 2;
            var line = lines.FirstOrDefault(l =>
            {
                double top = l.Min(x => x.Box.Y), bottom = l.Max(x => x.Box.Y + x.Box.Height);
                double overlap = Math.Min(bottom, w.Box.Y + w.Box.Height) - Math.Max(top, w.Box.Y);
                return (cy >= top && cy <= bottom) || overlap > 0.5 * Math.Min(bottom - top, w.Box.Height);
            });
            if (line == null) lines.Add(line = new List<Word>());
            line.Add(w);
        }
        var outLines = new JsonArray();
        foreach (var l in lines.OrderBy(l => l.Min(x => x.Box.Y)))
        {
            l.Sort((a, b) => a.Box.X.CompareTo(b.Box.X));
            var best = string.Join(" ", l.Select(w => w.Candidates[0]));
            // Other readings: swap one word for its next candidate, best-placed words first.
            var alts = new List<string>();
            for (int k = 1; k <= 2 && alts.Count < 3; k++)
                for (int i = 0; i < l.Count && alts.Count < 3; i++)
                {
                    if (l[i].Candidates.Length <= k) continue;
                    var alt = string.Join(" ", l.Select((w, j) => j == i ? w.Candidates[k] : w.Candidates[0]));
                    if (alt != best && !alts.Contains(alt)) alts.Add(alt);
                }
            double x0 = l.Min(w => w.Box.X), y0 = l.Min(w => w.Box.Y);
            double x1 = l.Max(w => w.Box.X + w.Box.Width), y1 = l.Max(w => w.Box.Y + w.Box.Height);
            outLines.Add((JsonNode)new JsonObject
            {
                ["text"] = best,
                ["confidence"] = Confidence(best),
                ["alternatives"] = new JsonArray(alts.Select(a => (JsonNode)JsonValue.Create(a)!).ToArray()),
                ["box"] = new JsonArray(x0 / W, y0 / H, (x1 - x0) / W, (y1 - y0) / H),
            });
        }
        return outLines;
    }

    static readonly HashSet<string> ShortWords = new(StringComparer.OrdinalIgnoreCase)
    {
        "an", "as", "at", "be", "by", "do", "go", "he", "hi", "if", "in", "is", "it", "me", "my", "no", "of", "ok",
        "on", "or", "so", "to", "up", "us", "we", "ai", "ml", "id", "pi",
    };

    /// The Windows recogniser gives no score, and it reads something even in a tick, a dot or a small
    /// circle ("v", "o", "0"). Apple's recogniser scores those low, and the app leaves low-scored one- and
    /// two-letter readings as ink when it converts by itself. So: longer readings and real short words get
    /// a high score; any other one- or two-character reading gets a low one. (K still converts them.)
    internal static double Confidence(string text)
    {
        var core = new string(text.Where(char.IsLetterOrDigit).ToArray());
        if (core.Length > 2) return 0.9;
        if (core.Length == 2 && (ShortWords.Contains(core) || core.All(char.IsDigit))) return 0.9;
        if (core.Length == 1 && core[0] >= '2' && core[0] <= '9') return 0.9;
        return 0.5;
    }

    // ───────────── ocr: Windows.Media.Ocr on a picture (fallback when there is no ink recogniser) ─────────────

    static OcrEngine? ocrEngine;
    static bool ocrTried;

    static OcrEngine? OcrEngineFor()
    {
        if (ocrTried) return ocrEngine;
        ocrTried = true;
        try
        {
            ocrEngine = OcrEngine.TryCreateFromLanguage(new Windows.Globalization.Language("en-US")) ?? OcrEngine.TryCreateFromUserProfileLanguages();
        }
        catch
        {
            ocrEngine = null;
        }
        return ocrEngine;
    }

    static JsonObject Ocr(string path)
    {
        var engine = OcrEngineFor();
        if (engine == null) return Error(NotAvailable);
        if (!File.Exists(path)) return Error("Could not read image");
        var file = StorageFile.GetFileFromPathAsync(Path.GetFullPath(path)).AsTask().GetAwaiter().GetResult();
        using IRandomAccessStream stream = file.OpenAsync(FileAccessMode.Read).AsTask().GetAwaiter().GetResult();
        var dec = BitmapDecoder.CreateAsync(stream).AsTask().GetAwaiter().GetResult();
        double W = dec.PixelWidth, H = dec.PixelHeight;
        // The OCR engine has a size limit; shrink big pictures to fit (boxes stay normalised, so nothing else changes).
        double s = Math.Min(1, OcrEngine.MaxImageDimension / Math.Max(W, H));
        var t = new BitmapTransform { ScaledWidth = (uint)Math.Max(1, W * s), ScaledHeight = (uint)Math.Max(1, H * s), InterpolationMode = BitmapInterpolationMode.Fant };
        using var bmp = dec.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Premultiplied, t, ExifOrientationMode.IgnoreExifOrientation, ColorManagementMode.DoNotColorManage)
            .AsTask().GetAwaiter().GetResult();
        var res = engine.RecognizeAsync(bmp).AsTask().GetAwaiter().GetResult();
        double sw = t.ScaledWidth, sh = t.ScaledHeight;
        var lines = new JsonArray();
        foreach (var line in res.Lines)
        {
            if (line.Words.Count == 0 || string.IsNullOrWhiteSpace(line.Text)) continue;
            double x0 = line.Words.Min(w => w.BoundingRect.X), y0 = line.Words.Min(w => w.BoundingRect.Y);
            double x1 = line.Words.Max(w => w.BoundingRect.X + w.BoundingRect.Width), y1 = line.Words.Max(w => w.BoundingRect.Y + w.BoundingRect.Height);
            lines.Add((JsonNode)new JsonObject
            {
                ["text"] = line.Text,
                ["confidence"] = 0.7,
                ["alternatives"] = new JsonArray(),
                ["box"] = new JsonArray(x0 / sw, y0 / sh, (x1 - x0) / sw, (y1 - y0) / sh),
            });
        }
        return new JsonObject { ["lines"] = lines };
    }
}
