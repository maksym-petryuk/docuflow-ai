import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ScanLine,
  ShieldCheck,
  Table2,
  Layers3,
  UploadCloud,
  CheckCircle2,
  Play,
  FileText,
  ChevronDown,
  Store,
  Calculator,
  BriefcaseBusiness,
  ArrowDownToLine,
} from 'lucide-react';
import { motion } from 'motion/react';
import { Brand } from './ui';
import type { Extraction } from '../server/schema';

const features = [
  {
    Icon: ScanLine,
    title: 'Read the source',
    body: 'Extract embedded PDF text or recognize English and Ukrainian text in scanned pages and images.',
  },
  {
    Icon: Layers3,
    title: 'Review in context',
    body: 'Keep the original beside the extracted fields. Edit amounts, names, and line items with the source in view.',
  },
  {
    Icon: Table2,
    title: 'Export clean rows',
    body: 'Send one document or a batch to a spreadsheet or another tool with CSV, XLSX, and JSON.',
  },
];
const cases = [
  {
    Icon: Store,
    title: 'Retail',
    body: 'Capture supplier invoices and delivery notes as stock comes in.',
  },
  {
    Icon: Calculator,
    title: 'Accounting',
    body: 'Review dates, taxes, and totals before preparing a spreadsheet.',
  },
  {
    Icon: BriefcaseBusiness,
    title: 'Small business',
    body: 'Turn a folder of receipts into a structured record you can search.',
  },
];
const questions = [
  [
    'Which files can I upload?',
    'PDF, JPG, JPEG, and PNG files up to 15 MB each. A PDF can contain up to 20 pages.',
  ],
  [
    'Can it read scanned documents?',
    'Yes. Docuflow uses Tesseract to read scanned pages and images in English and Ukrainian. Clear, upright scans give the best results.',
  ],
  [
    'Where are documents processed?',
    'The application processes files on its own server. It uses local OCR and extraction rules without sending document content to an AI service.',
  ],
  [
    'Can I correct extracted values before exporting?',
    'Yes. Open the document viewer to edit fields and line items, then save or mark the document as reviewed.',
  ],
];
export function Landing() {
  const [stage, setStage] = useState<'ready' | 'reading' | 'done'>('ready');
  const [result, setResult] = useState<Extraction['fields'] | null>(null);
  async function demo() {
    if (stage === 'done') {
      setStage('ready');
      setResult(null);
      return;
    }
    setStage('reading');
    try {
      const { RuleBasedExtractionProvider } = await import('../server/rules');
      const text =
        'Invoice\nInvoice Number: INV-1042\nDate: 2026-06-18\nSupplier: Northline Studio\nCurrency: USD\nTax: 48.00\nTotal: 288.00';
      const data = await new RuleBasedExtractionProvider().extract([
        { text, method: 'PDF text', confidence: null },
      ]);
      setResult(data.fields);
      setStage('done');
    } catch {
      setStage('ready');
    }
  }
  return (
    <div className="landing">
      <header className="marketing-header">
        <div className="marketing-inner">
          <Brand />
          <nav aria-label="Landing navigation">
            <a href="#features">Features</a>
            <a href="#workflow">How it works</a>
            <a href="#security">Security</a>
          </nav>
          <div className="marketing-actions">
            <Link to="/login" className="button button-quiet">
              Sign in
            </Link>
            <Link to="/register" className="button button-primary">
              Get started
            </Link>
          </div>
        </div>
      </header>
      <main>
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">
              <ScanLine size={15} /> DOCUMENT AUTOMATION
            </span>
            <h1>
              Paperwork in.
              <br />
              <em>Structured data out.</em>
            </h1>
            <p>
              Turn PDFs, receipts, and scans into structured data. Review every field alongside the
              original, then export it in the format your workflow needs.
            </p>
            <div className="hero-actions">
              <Link className="button button-primary" to="/register">
                Get started
              </Link>
              <a className="button button-outline" href="#demo">
                <Play size={15} /> Try the demo
              </a>
            </div>
            <div className="hero-note">
              <ShieldCheck size={16} /> Local OCR · English & Ukrainian · CSV, XLSX & JSON
            </div>
          </div>
          <motion.div
            id="demo"
            className="demo-frame"
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <div className="demo-top">
              <div className="demo-file-icon">
                <FileText size={20} />
              </div>
              <div>
                <strong>Invoice preview</strong>
                <small>Synthetic example</small>
              </div>
              <span className="demo-tag">Interactive demo</span>
            </div>
            <div className="demo-body">
              <div className="demo-paper">
                <div className="paper-brand">
                  <span /> NORTHLINE STUDIO
                </div>
                <h3>Invoice</h3>
                <p>INV-1042 · 18 June 2026</p>
                <div className="paper-divider" />
                <div className="paper-row">
                  <span>Design services</span>
                  <strong>$240.00</strong>
                </div>
                <div className="paper-row">
                  <span>Tax</span>
                  <strong>$48.00</strong>
                </div>
                <div className="paper-row paper-total">
                  <span>Total</span>
                  <strong>$288.00</strong>
                </div>
              </div>
              <div className="demo-output">
                <div className="output-heading">
                  <ScanLine size={17} /> Extracted data
                </div>
                {[
                  ['Document number', result?.number],
                  ['Supplier', result?.supplier],
                  [
                    'Total',
                    result?.total == null ? null : result.currency + ' ' + result.total.toFixed(2),
                  ],
                ].map(([label, value]) => (
                  <div className="demo-field" key={label}>
                    <span>{label}</span>
                    <strong>{value ?? '—'}</strong>
                  </div>
                ))}
              </div>
            </div>
            <div className="demo-bottom">
              <span aria-live="polite">
                {stage === 'done' ? (
                  <>
                    <CheckCircle2 size={16} /> Demo complete
                  </>
                ) : stage === 'reading' ? (
                  'Reading sample…'
                ) : (
                  'Extract from sample text'
                )}
              </span>
              <button
                className="button button-primary button-small"
                onClick={demo}
                disabled={stage === 'reading'}
              >
                {stage === 'done' ? 'Reset demo' : 'Run demo'}
              </button>
            </div>
          </motion.div>
        </section>
        <section className="band" id="features">
          <div className="content-wrap">
            <div className="section-heading">
              <span className="eyebrow">THE WORKSPACE</span>
              <h2>From scanned page to spreadsheet</h2>
            </div>
            <div className="feature-grid">
              {features.map(({ Icon, title, body }) => (
                <article className="feature" key={title}>
                  <div className="feature-icon">
                    <Icon size={23} />
                  </div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
        <section className="content-wrap workflow" id="workflow">
          <div className="section-heading">
            <span className="eyebrow">WORKFLOW</span>
            <h2>Upload, verify, and export</h2>
          </div>
          <div className="workflow-grid">
            {[
              {
                Icon: UploadCloud,
                title: 'Upload',
                body: 'Drop in a PDF, photo, or a batch of files.',
              },
              {
                Icon: ScanLine,
                title: 'Extract',
                body: 'Docuflow reads each page and identifies available fields.',
              },
              {
                Icon: CheckCircle2,
                title: 'Review',
                body: 'Check the source and correct fields or totals.',
              },
              {
                Icon: ArrowDownToLine,
                title: 'Export',
                body: 'Download the reviewed data in your preferred format.',
              },
            ].map(({ Icon, title, body }) => (
              <article key={title}>
                <div className="feature-icon">
                  <Icon size={21} />
                </div>
                <h3>{title}</h3>
                <p>{body}</p>
              </article>
            ))}
          </div>
        </section>
        <section className="band">
          <div className="content-wrap">
            <div className="section-heading">
              <span className="eyebrow">USE CASES</span>
              <h2>Built for day-to-day documents</h2>
            </div>
            <div className="feature-grid">
              {cases.map(({ Icon, title, body }) => (
                <article className="feature" key={title}>
                  <div className="feature-icon mint">
                    <Icon size={23} />
                  </div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>
        <section className="content-wrap security-section" id="security">
          <div className="feature-icon">
            <ShieldCheck size={28} />
          </div>
          <div>
            <h2>Private by design</h2>
            <p>
              Documents are stored in the application database behind your account. Recognition runs
              locally on the application server, and only the document owner can download, view, or
              export a file.
            </p>
          </div>
        </section>
        <section className="band" id="faq">
          <div className="content-wrap faq">
            <div className="section-heading">
              <h2>Frequently asked questions</h2>
            </div>
            {questions.map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <ChevronDown size={19} />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="content-wrap end-cta">
          <h2>Ready to review your first document?</h2>
          <Link className="button button-primary" to="/register">
            Get started
          </Link>
        </section>
      </main>
      <footer className="marketing-footer">
        <Brand />
        <span>Document processing workspace</span>
        <a href="#faq">FAQ</a>
      </footer>
    </div>
  );
}
