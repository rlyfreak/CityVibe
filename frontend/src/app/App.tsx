/* Каркас приложения: провайдеры, публичный layout и ленивая админка. */
import {
  Component,
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ToastProvider } from "../shared/ui/Toasts";
import { Icon, Logo } from "../shared/ui/icons";
import { Spinner } from "../shared/ui/bits";
import HomePage from "../pages/HomePage";
import CatalogPage from "../pages/CatalogPage";
import PlacePage from "../pages/PlacePage";
import { CollectionsPage, CollectionPage } from "../pages/CollectionsPage";
import { LegalPage, ContactPage } from "../pages/LegalPage";
import NotFoundPage from "../pages/NotFoundPage";

const AdminApp = lazy(() => import("./AdminApp"));

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        gcTime: 5 * 60_000,
        staleTime: 15_000,
      },
    },
  });
}

/* Назад — возвращаем позицию списка; вперёд — наверх; смена фильтров не дёргает скролл */
function ScrollManager() {
  const loc = useLocation();
  const navType = useNavigationType();
  const keyRef = useRef(loc.key);
  keyRef.current = loc.key;
  useEffect(() => {
    const save = () =>
      sessionStorage.setItem(
        "cv.scroll." + keyRef.current,
        String(window.scrollY),
      );
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, []);
  useEffect(() => {
    if (loc.hash) {
      document.querySelector(loc.hash)?.scrollIntoView({ block: "start" });
      return;
    }
    if (navType === "POP")
      window.scrollTo(
        0,
        Number(sessionStorage.getItem("cv.scroll." + loc.key) ?? 0),
      );
    else if (navType === "PUSH") window.scrollTo(0, 0);
  }, [loc.key, loc.hash, navType]);
  return null;
}

function OfflineBanner() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true),
      off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  if (online) return null;
  return (
    <div className="offline" role="alert">
      <Icon name="wifi-off" size={16} /> Нет соединения — показываем последние
      загруженные данные
    </div>
  );
}

function Layout() {
  return (
    <div style={{ ["--top-h" as string]: "60px" }}>
      <a className="skip-link" href="#main">
        К содержимому
      </a>
      <div className="top-fixed">
        <header className="site-header">
          <div className="container">
            <Link to="/" className="logo" aria-label="CityVibe — на главную">
              <Logo /> CityVibe
            </Link>
            <nav className="header-nav" aria-label="Основные разделы">
              <NavLink
                to="/places"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Каталог
              </NavLink>
              <NavLink
                to="/collections"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Подборки
              </NavLink>
              <NavLink
                to="/contact"
                className={({ isActive }) => (isActive ? "active" : "")}
              >
                Обратная связь
              </NavLink>
            </nav>
            <div className="header-cta">
              <Link to="/places" className="btn btn-primary">
                <Icon name="sliders" size={16} /> Подобрать
              </Link>
            </div>
          </div>
        </header>
      </div>
      <OfflineBanner />
      <main id="main">
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="container">
          <div className="footer-grid">
            <div>
              <Link to="/" className="logo" style={{ marginBottom: 10 }}>
                <Logo /> CityVibe
              </Link>
              <p className="small" style={{ maxWidth: 280 }}>
                Лучший гид по Белгороду: короткий путь от «куда сходить?» до
                нескольких подходящих мест
              </p>
            </div>
            <div>
              <h4>Разделы</h4>
              <Link to="/places">Каталог и подбор</Link>
              <Link to="/collections">Подборки</Link>
            </div>
            <div>
              <h4>Правила</h4>
              <Link to="/legal/privacy">Политика ПДн</Link>
              <Link to="/legal/terms">Условия использования</Link>
              <Link to="/legal/cookies">Cookies и логи</Link>
              <Link to="/legal/moderation">Правила модерации</Link>
            </div>
            <div>
              <h4>Связь</h4>
              <Link to="/contact">Написать нам</Link>
              <a href="mailto:operator@cityvibe.example">
                operator@cityvibe.example
              </a>
              <Link to="/admin/login">Вход для команды</Link>
            </div>
          </div>
          <div className="footer-bottom">© 2026 CityVibe. Все права защищены.</div>
        </div>
      </footer>
      {/* Три раздела вместо четырёх: подбор и каталог объединены */}
      <nav className="tabbar" aria-label="Навигация">
        <NavLink
          to="/"
          end
          className={({ isActive }) => (isActive ? "active" : "")}
        >
          <Icon name="home" size={22} />
          Главная
        </NavLink>
        <NavLink
          to="/places"
          className={({ isActive }) => (isActive ? "active" : "")}
        >
          <Icon name="grid" size={22} />
          Каталог
        </NavLink>
        <NavLink
          to="/collections"
          className={({ isActive }) => (isActive ? "active" : "")}
        >
          <Icon name="layers" size={22} />
          Подборки
        </NavLink>
        <NavLink
          to="/contact"
          className={({ isActive }) => (isActive ? "active" : "")}
        >
          <Icon name="mail" size={22} />
          Связь
        </NavLink>
      </nav>
    </div>
  );
}

class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div
          className="container"
          style={{ paddingTop: 120, paddingBottom: 60 }}
        >
          <div className="card empty">
            <Icon name="alert" size={40} />
            <h3>Приложение споткнулось</h3>
            <p>Перезагрузите страницу — локальные данные не потеряются.</p>
            <div className="row">
              <button
                className="btn btn-solid"
                onClick={() => location.reload()}
              >
                Перезагрузить
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [client] = useState(makeClient);
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <BrowserRouter
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <ScrollManager />
          <ErrorBoundary>
            <Routes>
              <Route
                path="/admin/*"
                element={
                  <Suspense
                    fallback={
                      <div className="container" style={{ paddingTop: 120 }}>
                        <div className="row">
                          <Spinner size={22} />
                          <span className="muted">Загружаем панель…</span>
                        </div>
                      </div>
                    }
                  >
                    <AdminApp />
                  </Suspense>
                }
              />
              <Route element={<Layout />}>
                <Route path="/" element={<HomePage />} />
                <Route path="/places" element={<CatalogPage />} />
                <Route path="/places/:slug" element={<PlacePage />} />
                <Route path="/collections" element={<CollectionsPage />} />
                <Route path="/collections/:slug" element={<CollectionPage />} />
                <Route path="/legal/:kind" element={<LegalPage />} />
                <Route path="/contact" element={<ContactPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </ErrorBoundary>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}
