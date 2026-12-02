import { reviewChecks } from './review-checks';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownToLine,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FileText,
  Maximize,
  Minus,
  Plus,
  RefreshCcw,
  Trash2,
} from 'lucide-react';
import { active, api, docTypes, downloadExport, exportFormats, type Detail } from './api';
import type { Extraction, Format } from '../server/schema';
import { Dialog, Empty, message, Skeleton, StatusPill, useNotice } from './ui';
import type { WorkspaceContext } from './workspace';

export function Viewer() {
  const { id } = useParams();
  const doc = useQuery({
    queryKey: ['document', id],
    queryFn: () => api<Detail>('/documents/' + id),
    refetchInterval: (query) =>
      query.state.data && active(query.state.data.status) ? 1500 : false,
  });
  if (doc.isPending) return <Skeleton count={6} />;
  if (!doc.data)
    return (
      <Empty title="Document unavailable" description={message(doc.error)}>
        <Link className="button button-outline" to="/app/documents">
          Return to documents
        </Link>
      </Empty>
    );
  return <DocumentView key={doc.data.id + ':' + doc.data.version} doc={doc.data} />;
}

const fields = [
  { key: 'number', label: 'Document number', kind: 'text' },
  { key: 'date', label: 'Document date', kind: 'date' },
  { key: 'supplier', label: 'Supplier', kind: 'text' },
  { key: 'customer', label: 'Customer', kind: 'text' },
  { key: 'currency', label: 'Currency', kind: 'text' },
  { key: 'subtotal', label: 'Subtotal', kind: 'number' },
  { key: 'tax', label: 'Tax', kind: 'number' },
  { key: 'total', label: 'Total', kind: 'number' },
] as const;
const itemColumns = [
  { key: 'description', label: 'Description' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'unitPrice', label: 'Unit price' },
  { key: 'lineTotal', label: 'Line total' },
] as const;
const numberOrNull = (value: string) => (value === '' ? null : Number(value));

function DocumentView({ doc }: { doc: Detail }) {
  const { user } = useOutletContext<WorkspaceContext>();
  const [tab, setTab] = useState<'data' | 'original'>('data');
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [format, setFormat] = useState(user.export_format);
  const [type, setType] = useState(doc.type);
  const [draft, setDraft] = useState(doc.fields);
  const [items, setItems] = useState(doc.items);
  const [working, setWorking] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'reprocess' | null>(null);
  const confirmDialog = useRef<HTMLDialogElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const cache = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const preview = useQuery({
    queryKey: ['preview', doc.id, page],
    queryFn: async () => {
      const response = await fetch('/api/documents/' + doc.id + '/pages/' + page);
      if (!response.ok) throw new Error('The preview could not be loaded.');
      return {
        blob: await response.blob(),
        count: Number(response.headers.get('X-Page-Count') ?? 1),
      };
    },
    staleTime: 60000,
  });
  const [previewUrl, setPreviewUrl] = useState('');
  useEffect(() => {
    if (!preview.data?.blob) return;
    const url = URL.createObjectURL(preview.data.blob);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
      setPreviewUrl('');
    };
  }, [preview.data]);
  useEffect(() => {
    if (confirm) confirmDialog.current?.showModal();
  }, [confirm]);

  const ready = !!draft && !active(doc.status) && doc.status !== 'FAILED';
  const changed =
    JSON.stringify([type, draft, items]) !== JSON.stringify([doc.type, doc.fields, doc.items]);
  const review = draft ? reviewChecks({ type, fields: draft, items }) : null;

  async function action(fn: () => Promise<void>) {
    setWorking(true);
    try {
      await fn();
    } catch (error) {
      notify(message(error), 'error');
    } finally {
      setWorking(false);
    }
  }
  async function refresh() {
    await Promise.all([
      cache.invalidateQueries({ queryKey: ['document', doc.id] }),
      cache.invalidateQueries({ queryKey: ['documents'] }),
      cache.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  }
  function save(reviewed: boolean) {
    if (!draft || !form.current?.reportValidity()) return;
    void action(async () => {
      await api('/documents/' + doc.id, {
        method: 'PATCH',
        body: JSON.stringify({
          type,
          fields: draft,
          items,
          version: doc.version,
          ...(reviewed ? { reviewed: true } : {}),
        }),
      });
      await refresh();
      notify(reviewed ? 'Document marked as reviewed.' : 'Changes saved.');
    });
  }
  function confirmAction() {
    const choice = confirm;
    confirmDialog.current?.close();
    void action(async () => {
      if (choice === 'delete') {
        await api('/documents/' + doc.id, { method: 'DELETE' });
        cache.removeQueries({ queryKey: ['preview', doc.id] });
        navigate('/app/documents', { replace: true });
        void cache.invalidateQueries({ queryKey: ['documents'] });
        void cache.invalidateQueries({ queryKey: ['dashboard'] });
        notify('Document deleted.');
      } else if (choice === 'reprocess') {
        await api('/documents/' + doc.id + '/reprocess', { method: 'POST' });
        await refresh();
        notify('Document queued for processing.');
      }
    });
  }
  function updateField(key: (typeof fields)[number]['key'], input: string, kind: string) {
    if (!draft) return;
    setDraft({
      ...draft,
      [key]:
        kind === 'number'
          ? numberOrNull(input)
          : key === 'currency'
            ? input.toUpperCase() || null
            : input || null,
    });
  }
  function updateItem(index: number, key: (typeof itemColumns)[number]['key'], input: string) {
    setItems((previous) =>
      previous.map((item, i) =>
        i === index
          ? { ...item, [key]: key === 'description' ? input : numberOrNull(input) }
          : item,
      ),
    );
  }
  return (
    <>
      <Link className="back-link" to="/app/documents">
        <ChevronLeft size={17} /> Documents
      </Link>
      <div className="page-intro viewer-heading">
        <div>
          <h1>{doc.name}</h1>
          <div className="viewer-meta">
            <StatusPill status={doc.status} />
            {doc.method && <span>{doc.method} · Local rules</span>}
            {doc.confidence !== null && (
              <span>Mean OCR confidence {doc.confidence.toFixed(1)}%</span>
            )}
          </div>
        </div>
        <div className="viewer-actions">
          <a
            className="button button-outline button-small"
            href={'/api/documents/' + doc.id + '/file'}
          >
            <ArrowDownToLine size={16} /> Original file
          </a>
          <button
            className="icon-button"
            disabled={working || active(doc.status)}
            aria-label="Reprocess document"
            title="Reprocess document"
            onClick={() => setConfirm('reprocess')}
          >
            <RefreshCcw size={18} />
          </button>
          <button
            className="icon-button danger-text"
            disabled={working}
            aria-label="Delete document"
            title="Delete document"
            onClick={() => setConfirm('delete')}
          >
            <Trash2 size={18} />
          </button>
        </div>
      </div>
      <div className="viewer-tabs" aria-label="Viewer sections">
        <button
          className="button button-outline"
          aria-pressed={tab === 'original'}
          onClick={() => setTab('original')}
        >
          Original
        </button>
        <button
          className="button button-outline"
          aria-pressed={tab === 'data'}
          onClick={() => setTab('data')}
        >
          Extracted data
        </button>
      </div>
      <div className="viewer-grid" data-tab={tab}>
        <section className="panel original-panel" ref={previewRef}>
          <div className="panel-heading">
            <div>
              <h2>Original document</h2>
            </div>
            <div className="preview-controls">
              <button
                className="icon-button"
                aria-label="Zoom out"
                disabled={zoom <= 50}
                onClick={() => setZoom(zoom - 25)}
              >
                <Minus size={17} />
              </button>
              <span>{zoom}%</span>
              <button
                className="icon-button"
                aria-label="Zoom in"
                disabled={zoom >= 200}
                onClick={() => setZoom(zoom + 25)}
              >
                <Plus size={17} />
              </button>
              <button
                className="icon-button"
                aria-label="Toggle fullscreen"
                onClick={() => {
                  const result = document.fullscreenElement
                    ? document.exitFullscreen()
                    : previewRef.current?.requestFullscreen();
                  void result?.catch(() => notify('Fullscreen is unavailable.', 'error'));
                }}
              >
                <Maximize size={17} />
              </button>
            </div>
          </div>
          <div className="preview-stage">
            {preview.isPending ? (
              <Skeleton />
            ) : preview.isError ? (
              <Empty title="Preview unavailable" description={message(preview.error)} />
            ) : (
              previewUrl && (
                <img alt={'Original page ' + page} src={previewUrl} style={{ width: zoom + '%' }} />
              )
            )}
          </div>
          <div className="preview-pagination">
            <button
              className="icon-button"
              aria-label="Previous document page"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <span>
              Page {page} of {preview.data?.count ?? doc.pages.length ?? 1}
            </span>
            <button
              className="icon-button"
              aria-label="Next document page"
              disabled={page >= (preview.data?.count ?? doc.pages.length)}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </section>
        <section className="panel data-panel">
          <div className="panel-heading">
            <div>
              <h2>Extracted data</h2>
              <p>Verify the values against the original document.</p>
            </div>
            <FileText size={19} />
          </div>
          {!ready ? (
            <Empty
              title={doc.status === 'FAILED' ? 'Processing failed' : 'Extraction in progress'}
              description={
                doc.error ?? 'Fields will appear here once the document finishes processing.'
              }
            />
          ) : (
            <>
              <form
                ref={form}
                onSubmit={(event) => {
                  event.preventDefault();
                  save(false);
                }}
              >
                <label>
                  Document type
                  <select
                    value={type}
                    onChange={(event) => setType(event.target.value as Extraction['type'])}
                  >
                    {docTypes.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
                <div className="form-grid">
                  {fields.map(({ key, label, kind }) => (
                    <label key={key}>
                      {label}
                      <input
                        type={kind}
                        value={draft[key] ?? ''}
                        maxLength={key === 'currency' ? 3 : key === 'number' ? 100 : 300}
                        pattern={key === 'currency' ? '[A-Z]{3}' : undefined}
                        step={kind === 'number' ? 'any' : undefined}
                        min={kind === 'number' ? -1e12 : undefined}
                        max={kind === 'number' ? 1e12 : undefined}
                        onChange={(event) => updateField(key, event.target.value, kind)}
                      />
                    </label>
                  ))}
                </div>
                <div className="items-heading">
                  <h3>Line items</h3>
                  <button
                    type="button"
                    className="button button-outline button-small"
                    disabled={items.length >= 200}
                    onClick={() =>
                      setItems([
                        ...items,
                        { description: '', quantity: null, unitPrice: null, lineTotal: null },
                      ])
                    }
                  >
                    <Plus size={16} /> Add item
                  </button>
                </div>
                {items.length === 0 ? (
                  <p className="muted">No line items extracted.</p>
                ) : (
                  <div className="table-scroll item-table">
                    <table>
                      <thead>
                        <tr>
                          {itemColumns.map(({ label }) => (
                            <th key={label}>{label}</th>
                          ))}
                          <th>
                            <span className="sr-only">Actions</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((item, index) => (
                          <tr key={index}>
                            {itemColumns.map(({ key, label }) => (
                              <td key={key}>
                                <input
                                  aria-label={label + ' for item ' + (index + 1)}
                                  type={key === 'description' ? 'text' : 'number'}
                                  required={key === 'description'}
                                  maxLength={300}
                                  step="any"
                                  min={-1e12}
                                  max={1e12}
                                  value={item[key] ?? ''}
                                  onChange={(event) => updateItem(index, key, event.target.value)}
                                />
                              </td>
                            ))}
                            <td>
                              <button
                                className="icon-button danger-text"
                                type="button"
                                aria-label={'Remove item ' + (index + 1)}
                                onClick={() => setItems(items.filter((_, i) => i !== index))}
                              >
                                <Trash2 size={16} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {review &&
                  (review.discrepancies.length > 0 ||
                    review.missing.length > 0 ||
                    review.incompleteRows.length > 0) && (
                    <section className="warning review-warning" aria-label="Review warnings">
                      <CircleAlert size={18} />
                      <div aria-live="polite">
                        {review.discrepancies.length > 0 && (
                          <>
                            <strong>Amounts need review</strong>
                            <ul>
                              {review.discrepancies.map((warning) => (
                                <li key={warning}>{warning}</li>
                              ))}
                            </ul>
                          </>
                        )}
                        {(review.missing.length > 0 || review.incompleteRows.length > 0) && (
                          <>
                            <strong>Some data is missing</strong>
                            <ul>
                              {review.missing.length > 0 && (
                                <li>Check the original for {review.missing.join(', ')}.</li>
                              )}
                              {review.incompleteRows.map((warning) => (
                                <li key={warning}>{warning}</li>
                              ))}
                            </ul>
                          </>
                        )}
                        <p>
                          Check the original for discounts, rounding or values that were not
                          captured.
                        </p>
                      </div>
                    </section>
                  )}
                <div className="save-actions">
                  <button className="button button-outline" disabled={working || !changed}>
                    Save changes
                  </button>
                  <button
                    type="button"
                    className="button button-primary"
                    disabled={working || doc.status === 'REVIEWED'}
                    onClick={() => save(true)}
                  >
                    <Check size={17} /> Mark as reviewed
                  </button>
                </div>
              </form>
              <div className="viewer-export">
                <label>
                  Export format
                  <select
                    value={format}
                    onChange={(event) => setFormat(event.target.value as Format)}
                  >
                    {exportFormats.map((value) => (
                      <option key={value} value={value}>
                        {value.toUpperCase()}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="button button-outline"
                  disabled={working || changed}
                  onClick={() =>
                    void action(async () => {
                      await downloadExport([doc.id], format);
                      notify('Export downloaded.');
                    })
                  }
                >
                  <ArrowDownToLine size={16} /> Export
                </button>
              </div>
            </>
          )}
          {doc.pages.length > 0 && (
            <details className="raw-text">
              <summary>Raw OCR / PDF text</summary>
              {doc.pages.map((page) => (
                <div key={page.page}>
                  <h3>
                    Page {page.page} · {page.method}
                    {page.confidence === null ? '' : ' · ' + page.confidence.toFixed(1) + '%'}
                  </h3>
                  <pre>{page.raw_text || 'No text recognized.'}</pre>
                </div>
              ))}
            </details>
          )}
        </section>
      </div>
      {confirm && (
        <Dialog
          dialog={confirmDialog}
          title={confirm === 'delete' ? 'Delete document?' : 'Process this file again?'}
          onClose={() => setConfirm(null)}
        >
          <p>
            {confirm === 'delete'
              ? 'The original, extracted data, and processing job will be removed.'
              : 'A successful run replaces the current extraction and any edits.'}
          </p>
          <footer>
            <button
              className="button button-outline"
              onClick={() => confirmDialog.current?.close()}
            >
              Cancel
            </button>
            <button
              className={'button ' + (confirm === 'delete' ? 'button-danger' : 'button-primary')}
              onClick={confirmAction}
            >
              {confirm === 'delete' ? 'Delete document' : 'Reprocess document'}
            </button>
          </footer>
        </Dialog>
      )}
    </>
  );
}
