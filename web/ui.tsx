import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { Link } from 'react-router-dom';
import { ScanLine, FileText, Check, X, CircleAlert } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { statusLabel, type Status } from './api';

const Notice = createContext<(message: string, kind?: 'success' | 'error') => void>(
  () => undefined,
);
export const useNotice = () => useContext(Notice);
export function Notifications({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<{
    message: string;
    kind: 'success' | 'error';
    key: number;
  } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timeout);
  }, [notice]);
  return (
    <Notice.Provider
      value={(message, kind = 'success') => setNotice({ message, kind, key: Date.now() })}
    >
      {children}
      <div className="toast-area" aria-live="polite">
        <AnimatePresence>
          {notice && (
            <motion.div
              key={notice.key}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="toast"
            >
              {notice.kind === 'success' ? <Check size={19} /> : <CircleAlert size={19} />}{' '}
              {notice.message}
              <button
                className="icon-button"
                aria-label="Dismiss message"
                onClick={() => setNotice(null)}
              >
                <X size={17} />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Notice.Provider>
  );
}
export function Brand({ to = '/', large = false }: { to?: string; large?: boolean }) {
  return (
    <Link className={'brand ' + (large ? 'brand-large' : '')} to={to}>
      <span className="brand-mark">
        <ScanLine size={22} />
      </span>
      Docuflow<span className="brand-ai">AI</span>
    </Link>
  );
}
export function StatusPill({ status }: { status: Status }) {
  return (
    <span className={'status status-' + status.toLowerCase()}>
      <span />
      {statusLabel[status]}
    </span>
  );
}
export function Empty({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <FileText size={24} />
      </div>
      <strong>{title}</strong>
      <p>{description}</p>
      {children}
    </div>
  );
}
export function Skeleton({ count = 3 }: { count?: number }) {
  return (
    <div aria-label="Loading" role="status" className="skeleton-stack">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="skeleton" />
      ))}
    </div>
  );
}
export function Dialog({
  dialog,
  title,
  children,
  onClose,
}: {
  dialog: RefObject<HTMLDialogElement | null>;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <dialog ref={dialog} className="dialog" aria-label={title} onClose={onClose}>
      <header>
        <h2>{title}</h2>
        <button
          className="icon-button"
          aria-label="Close dialog"
          onClick={() => dialog.current?.close()}
        >
          <X size={20} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export const message = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong.';
