// Visual check: a diagram, a code block and a formula at normal size (screenshot → tests/e2e/out/visual.png).
import { _electron as electron } from 'playwright';
import * as fs from 'node:fs'; import * as os from 'node:os'; import * as path from 'node:path';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-v-')), ud = fs.mkdtempSync(path.join(os.tmpdir(), 'tkb-v-ud-'));
const app = await electron.launch({ args: ['.'], env: { ...process.env, TKB_DATA_DIR: dataDir, TKB_USER_DATA: ud } });
const win = await app.firstWindow();
await win.waitForFunction(() => !!window.__tkbBoard);
await win.evaluate(async () => {
  const b = window.__tkbBoard;
  b.setCamera({ x: -600, y: -420, z: 1 });
  b.insertDiagram('rag', { x: -60, y: -230 });
  b.commitCode({ id: 'code0000001', isNew: true, x: -560, y: 20, code: 'from openai import OpenAI\n\nclient = OpenAI()\nreply = client.chat(model="x", messages=msgs)  # call\nprint(reply.text, 42)', lang: 'python', fontSize: 18 }, 'from openai import OpenAI\n\nclient = OpenAI()\nreply = client.chat(model="x", messages=msgs)  # call\nprint(reply.text, 42)', 'python');
  b.commitMath({ id: 'math0000001', isNew: true, x: -560, y: 230, tex: '', fontSize: 30, color: '#f5f5f7' }, '\\mathrm{Attention}(Q,K,V)=\\mathrm{softmax}\\left(\\frac{QK^\\top}{\\sqrt{d_k}}\\right)V');
  b.clearSelection();
});
await win.waitForTimeout(900);
await win.screenshot({ path: 'tests/e2e/out/visual.png' });
await app.close();
fs.rmSync(dataDir, { recursive: true, force: true }); fs.rmSync(ud, { recursive: true, force: true });
