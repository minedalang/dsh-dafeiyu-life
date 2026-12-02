// Node 22 test event reporter for GitHub Actions. The native TAP reporter runs
// in parallel to a file; Node itself retains responsibility for the exit code.
import { appendFileSync } from 'node:fs';
import { relative, isAbsolute } from 'node:path';

const escapeData = value => String(value).replaceAll('%','%25').replaceAll('\r','%0D').replaceAll('\n','%0A');
const escapeProperty = value => escapeData(value).replaceAll(':','%3A').replaceAll(',','%2C');
const clip = (value, limit) => value.length > limit ? value.slice(0,limit)+'\n… (完整详情见 TAP 附件)' : value;
const plain = value => String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'');
const fence = value => '`'.repeat(Math.max(3,...(value.match(/`+/g) || []).map(s=>s.length+1)));

function describe(data, stderr) {
  const error = data.details?.error;
  const cause = error?.cause;
  const source = cause instanceof Error ? cause : error;
  const message = clip(plain(source?.message || error?.message || 'No additional error details'), 1800);
  const processError = !(cause instanceof Error) && stderr ? '\nChild stderr (tail):\n'+stderr : '';
  const stack = plain(source?.stack).split(/\r?\n/).filter(line => /^\s+at\s/.test(line)).slice(0,5).join('\n');
  const file = data.file ? relative(process.cwd(),data.file).replaceAll('\\','/') : '';
  const location = file ? `${file}:${data.line || 1}:${data.column || 1}` : '(unknown location)';
  return {name:clip(plain(data.name),400),file,line:data.line || 1,col:data.column || 1,location,message:message+processError,stack};
}

export default async function* reporter(source) {
  const failures = [];
  const stderrByFile = new Map();
  let summary;
  for await (const event of source) {
    if (event.type === 'test:stderr' && event.data.file) {
      const {file,message} = event.data;
      stderrByFile.set(file,(String(stderrByFile.get(file) || '')+plain(message)).slice(-2400));
    } else if (event.type === 'test:fail') {
      // Parent suites already report their failing children; avoid duplicates.
      if (event.data.details?.error?.failureType === 'subtestsFailed') continue;
      const item = describe(event.data,stderrByFile.get(event.data.file));
      failures.push(item);
      yield `\nFAIL ${item.location} — ${item.name.replace(/\r?\n/g,' ')}\n`;
      for (const line of [item.message,item.stack].join('\n').split(/\r?\n/)) yield `  | ${line}\n`;
      if (process.env.GITHUB_ACTIONS === 'true') {
        const local = item.file && !isAbsolute(item.file) && !item.file.startsWith('../');
        const props = local ? `file=${escapeProperty(item.file)},line=${item.line},col=${item.col},` : '';
        yield `::error ${props}title=${escapeProperty(item.name)}::${escapeData(item.message)}\n`;
      }
    } else if (event.type === 'test:summary' && !event.data.file) {
      summary = event.data;
    } else if (event.type === 'test:summary' && event.data.file) {
      stderrByFile.delete(event.data.file);
    }
  }
  const c = summary?.counts;
  const totals = c ? `Tests: ${c.tests} | Passed: ${c.passed} | Failed: ${c.failed} | Cancelled: ${c.cancelled} | Skipped: ${c.skipped} | Todo: ${c.todo}` : 'No final Node test summary received; inspect the TAP artifact and step exit status.';
  yield `\n${totals}\n`;
  if (process.env.GITHUB_STEP_SUMMARY) {
    const blocks = failures.map(item => {
      const detail = `${item.location}\n${item.name}\n${item.message}\n${item.stack}`;
      const ticks = fence(detail);
      return `${ticks}text\n${detail}\n${ticks}\n`;
    });
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,`## Node.js full regression\n\n${summary?.success === true ? '✅ Passed' : '❌ Failed or incomplete'}\n\n${totals}\n\n${blocks.length ? '### Failure details (parent wrappers omitted)\n\n'+blocks.join('\n') : ''}\nFull native TAP log: workflow artifact.\n`,'utf8');
  }
}
