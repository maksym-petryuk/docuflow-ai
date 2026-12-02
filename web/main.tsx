import { StrictMode, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Outlet,
  Route,
  Routes,
  useNavigate,
} from 'react-router-dom';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Files,
  Settings,
  LogOut,
  Menu,
  Moon,
  Sun,
  Upload,
  ShieldCheck,
  FileText,
} from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { api, ApiError, type User } from './api';
import { Landing } from './landing';
import { Dashboard, Documents, Preferences, UploadDialog } from './workspace';
import { Viewer } from './viewer';
import { Brand, message, Notifications, Skeleton, useNotice } from './ui';
import './styles.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
export function useUser() {
  return useQuery({ queryKey: ['user'], queryFn: () => api<User>('/auth/me'), staleTime: 30000 });
}
function Authentication({ register }: { register: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const user = useUser();
  const cache = useQueryClient();
  const navigate = useNavigate();
  if (user.data) return <Navigate to="/app" replace />;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    setError('');
    try {
      const result = await api<User>('/auth/' + (register ? 'register' : 'login'), {
        method: 'POST',
        body: JSON.stringify(data),
      });
      cache.setQueryData(['user'], result);
      navigate('/app', { replace: true });
    } catch (error) {
      setError(message(error));
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="auth-layout">
      <div className="auth-content">
        <Brand />
        <div className="auth-form">
          <h1>{register ? 'Create your workspace' : 'Welcome back'}</h1>
          <p>
            {register
              ? 'Start processing and reviewing your documents.'
              : 'Sign in to your Docuflow workspace.'}
          </p>
          <form onSubmit={submit}>
            {register && (
              <label>
                Full name
                <input name="name" autoComplete="name" required maxLength={100} />
              </label>
            )}
            <label>
              Email address
              <input name="email" type="email" autoComplete="email" required maxLength={254} />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={register ? 'new-password' : 'current-password'}
                minLength={12}
                maxLength={128}
                required
              />
              {register && <small>Use at least 12 characters.</small>}
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="button button-primary" disabled={pending}>
              {pending ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <p>
            {register ? 'Already have an account?' : 'New to Docuflow?'}{' '}
            <Link to={register ? '/login' : '/register'}>
              {register ? 'Sign in' : 'Create an account'}
            </Link>
          </p>
        </div>
      </div>
      <div className="auth-visual">
        <div className="auth-decoration">
          <FileText size={84} />
        </div>
        <h2>
          Move from documents
          <br />
          to decisions.
        </h2>
        <p>
          <ShieldCheck size={18} /> Local processing and private document storage
        </p>
      </div>
    </main>
  );
}
function Workspace() {
  const user = useUser();
  const cache = useQueryClient();
  const navigate = useNavigate();
  const notify = useNotice();
  const [open, setOpen] = useState(false);
  const [nav, setNav] = useState(false);
  const [logoutPending, setLogoutPending] = useState(false);
  const theme = user.data?.theme ?? 'light';
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    function apply() {
      document.documentElement.dataset.theme =
        theme === 'system' ? (media.matches ? 'dark' : 'light') : theme;
    }
    apply();
    media.addEventListener('change', apply);
    return () => {
      media.removeEventListener('change', apply);
      delete document.documentElement.dataset.theme;
    };
  }, [theme]);
  if (user.isPending)
    return (
      <main className="content-wrap">
        <Skeleton />
      </main>
    );
  if (user.error instanceof ApiError && user.error.status === 401)
    return <Navigate to="/login" replace />;
  if (!user.data)
    return (
      <main className="content-wrap">
        <p role="alert">{message(user.error)}</p>
        <button className="button button-primary" onClick={() => void user.refetch()}>
          Try again
        </button>
      </main>
    );
  const account = user.data;
  async function logout() {
    setLogoutPending(true);
    try {
      await api('/auth/logout', { method: 'POST' });
      cache.clear();
      navigate('/login', { replace: true });
    } catch (error) {
      notify(message(error), 'error');
    } finally {
      setLogoutPending(false);
    }
  }
  async function switchTheme() {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      cache.setQueryData(
        ['user'],
        await api<User>('/auth/me', {
          method: 'PATCH',
          body: JSON.stringify({ ...account, theme: next }),
        }),
      );
    } catch (error) {
      notify(message(error), 'error');
    }
  }
  return (
    <div className="workspace">
      <a className="skip-link" href="#workspace-content">
        Skip to content
      </a>
      <aside className={'sidebar ' + (nav ? 'sidebar-open' : '')}>
        <Brand to="/app" />
        <div className="sidebar-main">
          <span className="nav-caption">WORKSPACE</span>
          <nav aria-label="Workspace">
            <NavLink to="/app" end onClick={() => setNav(false)}>
              <LayoutDashboard size={19} /> Overview
            </NavLink>
            <NavLink to="/app/documents" onClick={() => setNav(false)}>
              <Files size={19} /> Documents
            </NavLink>
            <NavLink to="/app/settings" onClick={() => setNav(false)}>
              <Settings size={19} /> Settings
            </NavLink>
          </nav>
        </div>
        <div className="sidebar-bottom">
          <div className="account">
            <span className="avatar">{account.name.trim().slice(0, 2).toUpperCase()}</span>
            <span>
              <strong>{account.name}</strong>
              <small>{account.email}</small>
            </span>
          </div>
          <button
            className="icon-button"
            onClick={logout}
            disabled={logoutPending}
            aria-label="Sign out"
          >
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="workspace-header">
          <div className="workspace-location">
            <button
              className="icon-button mobile-menu"
              aria-label="Toggle sidebar"
              aria-expanded={nav}
              onClick={() => setNav(!nav)}
            >
              <Menu size={22} />
            </button>
            <span>Personal workspace</span>
          </div>
          <div>
            <button className="icon-button" onClick={switchTheme} aria-label="Toggle color theme">
              {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <button className="button button-primary button-small" onClick={() => setOpen(true)}>
              <Upload size={16} /> Upload document
            </button>
          </div>
        </header>
        <main id="workspace-content" className="workspace-content">
          <Outlet context={{ user: account, onUpload: () => setOpen(true) }} />
        </main>
      </div>
      {open && <UploadDialog onClose={() => setOpen(false)} />}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <Notifications>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/login" element={<Authentication key="login" register={false} />} />
              <Route path="/register" element={<Authentication key="register" register />} />
              <Route path="/app" element={<Workspace />}>
                <Route index element={<Dashboard />} />
                <Route path="documents" element={<Documents />} />
                <Route path="documents/:id" element={<Viewer />} />
                <Route path="settings" element={<Preferences />} />
              </Route>
              <Route
                path="*"
                element={
                  <main className="content-wrap">
                    <h1>Page not found</h1>
                    <Link to="/">Return to home</Link>
                  </main>
                }
              />
            </Routes>
          </Notifications>
        </BrowserRouter>
      </QueryClientProvider>
    </MotionConfig>
  </StrictMode>,
);
