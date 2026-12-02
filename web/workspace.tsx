import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowDownToLine,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  FileText,
  Files,
  Search,
  ShieldCheck,
  UploadCloud,
  X,
} from 'lucide-react';

import {
  active,
  api,
  dateLabel,
  docTypes,
  downloadExport,
  exportFormats,
  statusLabel,
  upload,
  type Doc,
  type Stats,
  type Status,
  type User,
} from './api';
import { Dialog, Empty, message, Skeleton, StatusPill, useNotice } from './ui';
import type { Format } from '../server/schema';

export type WorkspaceContext = { user: User; onUpload: () => void };
const ProcessingChart = lazy(() => import('./chart'));
const useWorkspace = () => useOutletContext<WorkspaceContext>();

function DocumentLink({ doc }: { doc: Doc }) {
  return (
    <Link className="document-link" to={'/app/documents/' + doc.id}>
      <span className="file-icon">
        <FileText size={18} />
      </span>
      <span>
        {doc.name}
        <small>
          {doc.mime === 'application/pdf'
            ? 'PDF file'
            : doc.mime === 'image/png'
              ? 'PNG image'
              : 'JPEG image'}
        </small>
      </span>
    </Link>
  );
}

export function Dashboard() {
  const { user, onUpload } = useWorkspace();
  const stats = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api<Stats>('/dashboard'),
    refetchInterval: 4000,
  });
  const data = stats.data;
  const cards = [
    { title: 'Total documents', value: data?.total, Icon: Files, color: 'purple' },
    { title: 'Processed', value: data?.processed, Icon: Check, color: 'mint' },
    { title: 'Pending review', value: data?.pending, Icon: Clock3, color: 'amber' },
    { title: 'Failed documents', value: data?.failed, Icon: CircleAlert, color: 'rose' },
  ];
  return (
    <>
      <div className="page-intro dashboard-intro">
        <div>
          <span className="eyebrow">WORKSPACE OVERVIEW</span>
          <h1>Welcome, {user.name.split(/\s+/)[0]}</h1>
          <p>Track document processing and see what needs your review.</p>
        </div>
      </div>
      {stats.isPending ? (
        <Skeleton count={5} />
      ) : stats.isError ? (
        <p role="alert" className="error">
          {message(stats.error)}
        </p>
      ) : (
        data && (
          <>
            <div className="metric-grid">
              {cards.map(({ title, value, Icon, color }) => (
                <article className="panel metric" key={title}>
                  <div className={'metric-icon ' + color}>
                    <Icon size={20} />
                  </div>
                  <span>{title}</span>
                  <strong>{value}</strong>
                </article>
              ))}
            </div>
            <div className="dashboard-grid">
              <section className="panel chart-panel">
                <div className="panel-heading">
                  <div>
                    <h2>Processing activity</h2>
                    <p>Documents processed in the last 7 days</p>
                  </div>
                  <Activity size={19} />
                </div>
                {data.trend.some(({ count }) => count > 0) ? (
                  <Suspense fallback={<Skeleton />}>
                    <ProcessingChart trend={data.trend} />
                  </Suspense>
                ) : (
                  <Empty
                    title="No processing activity"
                    description="This chart fills in as files finish processing."
                  />
                )}
              </section>
              <section className="panel chart-panel">
                <div className="panel-heading">
                  <div>
                    <h2>Document types</h2>
                    <p>Distribution across your workspace</p>
                  </div>
                  <Files size={19} />
                </div>
                {data.distribution.length ? (
                  <div className="distribution">
                    {data.distribution.map(({ type, count }, index) => (
                      <div className="distribution-row" key={type}>
                        <div>
                          <span>{type}</span>
                          <strong>{count}</strong>
                        </div>
                        <div className="bar">
                          <span
                            style={{
                              width: (100 * count) / data.total + '%',
                              background: ['#6759E8', '#36B5A0', '#E0A544', '#A280CB'][index],
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <Empty
                    title="No document types yet"
                    description="Your documents will appear here by type."
                  />
                )}
              </section>
            </div>
            <section className="panel recent">
              <div className="panel-heading">
                <div>
                  <h2>Recent documents</h2>
                  <p>Latest uploads in your workspace</p>
                </div>
                <Link className="button button-outline button-small" to="/app/documents">
                  View documents
                </Link>
              </div>
              {data.recent.length ? (
                <div className="recent-list">
                  {data.recent.map((doc) => (
                    <div key={doc.id}>
                      <DocumentLink doc={doc} />
                      <StatusPill status={doc.status} />
                    </div>
                  ))}
                </div>
              ) : (
                <Empty
                  title="Upload your first document"
                  description="Add a PDF or image to start extracting data."
                >
                  <button className="button button-primary button-small" onClick={onUpload}>
                    <UploadCloud size={17} /> Upload a file
                  </button>
                </Empty>
              )}
            </section>
          </>
        )
      )}
    </>
  );
}

export function UploadDialog({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [drag, setDrag] = useState(false);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  function add(next: File[]) {
    const batch = [...files, ...next];
    if (
      batch.length > 5 ||
      batch.some(
        (file) =>
          !file.size || file.size > 15 * 1024 * 1024 || !/\.(pdf|jpe?g|png)$/i.test(file.name),
      )
    ) {
      setError('Choose up to five PDF, JPEG, or PNG files of up to 15 MB each.');
      return;
    }
    setError('');
    setFiles(batch);
  }
  async function submit() {
    setBusy(true);
    setError('');
    setProgress(0);
    try {
      const docs = await upload(files, setProgress);
      void cache.invalidateQueries({ queryKey: ['documents'] });
      void cache.invalidateQueries({ queryKey: ['dashboard'] });
      notify(
        docs.length === 1
          ? 'Document queued for processing.'
          : docs.length + ' documents queued for processing.',
      );
      navigate(docs.length === 1 ? '/app/documents/' + docs[0].id : '/app/documents');
      onClose();
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog dialog={dialog} title="Upload documents" onClose={onClose}>
      <p>Select up to five files. Each file can be up to 15 MB.</p>
      <input
        ref={input}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png"
        multiple
        hidden
        onChange={(event) => {
          add(Array.from(event.currentTarget.files ?? []));
          event.currentTarget.value = '';
        }}
      />
      <button
        type="button"
        className={'dropzone ' + (drag ? 'dragging' : '')}
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          if (!busy) setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDrag(false);
          if (!busy) add(Array.from(event.dataTransfer.files));
        }}
      >
        <UploadCloud size={26} />
        <strong>Choose files or drop them here</strong>
        <span>PDF, JPG, JPEG, PNG</span>
      </button>
      <ul className="file-list">
        {files.map((file, index) => (
          <li key={index}>
            <FileText size={17} />
            <span>{file.name}</span>
            <button
              className="icon-button"
              aria-label={'Remove ' + file.name}
              disabled={busy}
              onClick={() => setFiles(files.filter((_, i) => i !== index))}
            >
              <X size={17} />
            </button>
          </li>
        ))}
      </ul>
      {busy && (
        <div role="status">
          <progress value={progress} max={100} />
          <p>{progress === 100 ? 'Validating files…' : progress + '% uploaded'}</p>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button className="button button-outline" onClick={() => dialog.current?.close()}>
          Close
        </button>
        <button className="button button-primary" disabled={!files.length || busy} onClick={submit}>
          {busy
            ? 'Uploading…'
            : files.length > 1
              ? 'Upload ' + files.length + ' files'
              : 'Upload file'}
        </button>
      </footer>
    </Dialog>
  );
}

export function Documents() {
  const { user, onUpload } = useWorkspace();
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [format, setFormat] = useState(user.export_format);
  const [exporting, setExporting] = useState(false);
  const notify = useNotice();
  useEffect(() => {
    const timeout = setTimeout(() => {
      setSearch(q);
    }, 250);
    return () => clearTimeout(timeout);
  }, [q]);
  const params = new URLSearchParams({ page: String(page), q: search, sort });
  if (status) params.set('status', status);
  if (type) params.set('type', type);
  const documents = useQuery({
    queryKey: ['documents', params.toString()],
    queryFn: () => api<{ rows: Doc[]; total: number }>('/documents?' + params),
    refetchInterval: (query) =>
      query.state.data?.rows.some((doc) => active(doc.status)) ? 2000 : false,
  });
  const rows = documents.data?.rows ?? [];
  const pages = Math.max(1, Math.ceil((documents.data?.total ?? 0) / 10));
  const eligible = rows
    .filter((doc) => !active(doc.status) && doc.status !== 'FAILED')
    .map((doc) => doc.id);
  useEffect(() => {
    if (documents.data && page > pages) setPage(pages);
  }, [documents.data, page, pages]);
  function toggle(id: string) {
    setSelected((previous) =>
      previous.includes(id)
        ? previous.filter((value) => value !== id)
        : previous.length < 50
          ? [...previous, id]
          : previous,
    );
  }
  function togglePage() {
    setSelected((previous) =>
      eligible.every((id) => previous.includes(id))
        ? previous.filter((id) => !eligible.includes(id))
        : [...new Set([...previous, ...eligible])].slice(0, 50),
    );
  }
  async function exportSelected() {
    setExporting(true);
    try {
      await downloadExport(selected, format);
      notify('Export downloaded.');
    } catch (error) {
      notify(message(error), 'error');
    } finally {
      setExporting(false);
    }
  }
  return (
    <>
      <div className="page-intro">
        <h1>Documents</h1>
        <p>Search, review, and export your document collection.</p>
      </div>
      <section className="panel documents-panel" aria-label="Document collection">
        <div className="filters">
          <label className="search">
            <Search size={18} />
            <input
              aria-label="Search documents"
              value={q}
              maxLength={100}
              onChange={(event) => {
                setQ(event.target.value);
                setPage(1);
              }}
              placeholder="Search documents…"
            />
          </label>
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {Object.entries(statusLabel).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by type"
            value={type}
            onChange={(event) => {
              setType(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All types</option>
            {docTypes.map((type) => (
              <option key={type}>{type}</option>
            ))}
          </select>
          <select
            aria-label="Sort documents"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value);
              setPage(1);
            }}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name A–Z</option>
            <option value="total">Highest total</option>
          </select>
        </div>
        {selected.length > 0 && (
          <div className="selection">
            <strong>{selected.length} selected</strong>
            <button className="button button-quiet button-small" onClick={() => setSelected([])}>
              Clear
            </button>
            <select
              aria-label="Batch export format"
              value={format}
              onChange={(event) => setFormat(event.target.value as Format)}
            >
              {exportFormats.map((value) => (
                <option key={value} value={value}>
                  {value.toUpperCase()}
                </option>
              ))}
            </select>
            <button
              className="button button-primary button-small"
              disabled={exporting}
              onClick={exportSelected}
            >
              <ArrowDownToLine size={16} /> Export selected
            </button>
          </div>
        )}
        {documents.isPending ? (
          <Skeleton />
        ) : documents.isError ? (
          <p role="alert" className="error">
            {message(documents.error)}
          </p>
        ) : rows.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Select exportable documents on this page"
                      checked={eligible.length > 0 && eligible.every((id) => selected.includes(id))}
                      disabled={!eligible.length}
                      onChange={togglePage}
                    />
                  </th>
                  <th>Document</th>
                  <th>Type</th>
                  <th>Uploaded</th>
                  <th>Status</th>
                  <th>Total</th>
                  <th>Method</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((doc) => (
                  <tr key={doc.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={'Select ' + doc.name}
                        disabled={!eligible.includes(doc.id)}
                        checked={selected.includes(doc.id)}
                        onChange={() => toggle(doc.id)}
                      />
                    </td>
                    <td>
                      <DocumentLink doc={doc} />
                    </td>
                    <td>{doc.type}</td>
                    <td>{dateLabel(doc.created_at)}</td>
                    <td>
                      <StatusPill status={doc.status as Status} />
                    </td>
                    <td>
                      {doc.total == null
                        ? '—'
                        : [doc.currency, doc.total.toLocaleString()].filter(Boolean).join(' ')}
                    </td>
                    <td>{doc.method ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={q || status || type ? 'No matching documents' : 'No documents yet'}
            description={
              q || status || type
                ? 'Change the search or filters to see more results.'
                : 'Upload a file to add it to your workspace.'
            }
          >
            {!q && !status && !type && (
              <button className="button button-primary button-small" onClick={onUpload}>
                Upload a file
              </button>
            )}
          </Empty>
        )}
        {documents.data && (
          <div className="pagination">
            <span>{documents.data.total} documents</span>
            <div>
              <button
                className="icon-button"
                aria-label="Previous page"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={18} />
              </button>
              <span>
                Page {page} of {pages}
              </span>
              <button
                className="icon-button"
                aria-label="Next page"
                disabled={page >= pages}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

export function Preferences() {
  const { user } = useWorkspace();
  const cache = useQueryClient();
  const notify = useNotice();
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    try {
      cache.setQueryData(
        ['user'],
        await api<User>('/auth/me', { method: 'PATCH', body: JSON.stringify(data) }),
      );
      notify('Settings saved.');
    } catch (error) {
      notify(message(error), 'error');
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <div className="page-intro">
        <h1>Settings</h1>
        <p>Manage your profile and document processing preferences.</p>
      </div>
      <div className="settings-grid">
        <form
          key={user.name + user.language + user.theme + user.export_format}
          onSubmit={submit}
          className="panel settings-panel"
        >
          <h2>Profile and preferences</h2>
          <div className="form-grid">
            <label>
              Full name
              <input required maxLength={100} name="name" defaultValue={user.name} />
            </label>
            <label>
              Email address
              <input value={user.email} readOnly />
            </label>
            <label>
              OCR language
              <select name="language" defaultValue={user.language}>
                <option value="eng+ukr">English and Ukrainian</option>
                <option value="eng">English</option>
                <option value="ukr">Ukrainian</option>
              </select>
            </label>
            <label>
              Theme
              <select name="theme" defaultValue={user.theme}>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
                <option value="system">System</option>
              </select>
            </label>
            <label>
              Default export format
              <select name="export_format" defaultValue={user.export_format}>
                {exportFormats.map((value) => (
                  <option key={value} value={value}>
                    {value.toUpperCase()}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button className="button button-primary" disabled={pending}>
            {pending ? 'Saving…' : 'Save preferences'}
          </button>
        </form>
        <aside className="panel settings-panel">
          <div className="feature-icon mint">
            <ShieldCheck size={22} />
          </div>
          <h2>Processing and privacy</h2>
          <p>
            <strong>Provider</strong>
            <br />
            Tesseract OCR and local extraction rules
          </p>
          <p>
            Files and extracted data are stored in the application database and accessed through
            your account. Documents are processed on the application server.
          </p>
        </aside>
      </div>
    </>
  );
}
