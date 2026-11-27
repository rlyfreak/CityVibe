/* ============================================================
   Админка: guard по сессии, каркас с боковой навигацией, маршруты.
   Сервер остаётся единственным источником авторизации — UI лишь
   прячет недоступное.
   ============================================================ */
import { useEffect, useState } from "react";
import {
  Routes,
  Route,
  NavLink,
  Navigate,
  Outlet,
  createPath,
  useLocation,
  useNavigate,
  Link,
} from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { ADMIN_SESSION_EXPIRED, api, ApiError, USE_MOCKS } from "../shared/api/client";
import { ERR } from "../shared/api/types";
import { useMe, useQueue, can } from "../shared/api/admin";
import { Icon, Logo } from "../shared/ui/icons";
import { RoleBadges, Modal } from "../shared/ui/adminBits";
import { Spinner } from "../shared/ui/bits";
import { useToast } from "../shared/ui/Toasts";
import LoginPage from "../pages/admin/LoginPage";
import PlacesAdmin from "../pages/admin/PlacesAdmin";
import PlaceEditor from "../pages/admin/PlaceEditor";
import QueueAdmin from "../pages/admin/QueueAdmin";
import {
  CollectionsAdmin,
  CollectionEditor,
} from "../pages/admin/CollectionsAdmin";
import AuditAdmin from "../pages/admin/RecordsAdmin";
import "../admin.css";

/* Guard: пока проверяем сессию — loader, без сессии — на вход с возвратом */
function Guard() {
  const loc = useLocation();
  const qc = useQueryClient();
  const { data: me, isPending, error } = useMe();
  useEffect(() => {
    const refresh = () => void qc.invalidateQueries({ queryKey: ["admin", "me"], exact: true });
    window.addEventListener(ADMIN_SESSION_EXPIRED, refresh);
    return () => window.removeEventListener(ADMIN_SESSION_EXPIRED, refresh);
  }, [qc]);
  if (isPending)
    return (
      <div className="adm-login-form" style={{ minHeight: "100vh" }}>
        <div className="row">
          <Spinner size={22} />
          <span className="muted">Проверяем сессию…</span>
        </div>
      </div>
    );
  if (error || !me)
    return (
      <Navigate to="/admin/login" replace state={{ from: createPath(loc) }} />
    );
  return <Outlet />;
}

function AdminLayout() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const nav = useNavigate();
  const toast = useToast();
  const [resetOpen, setResetOpen] = useState(false);
  const [resetting, setResetting] = useState(false);

  /* useQueue включает запрос для Moderator в деморежиме. */
  const queueParams = new URLSearchParams({ page_size: "50" });
  const { data: queue } = useQueue(queueParams);

  const logout = async () => {
    try {
      await api.logout();
    } catch (error) {
      if (!(error instanceof ApiError && error.is(ERR.AUTH))) {
        toast.push("error", "Не удалось выйти", error instanceof ApiError ? error.userMessage : undefined);
        return;
      }
    }
    qc.clear();
    nav("/admin/login", { replace: true });
  };
  const resetDemo = async () => {
    setResetting(true);
    try {
      await api.resetDemo();
      qc.clear();
      toast.push("success", "Каталог сброшен", "Войдите заново");
      nav("/admin/login", { replace: true });
    } catch (e) {
      toast.push(
        "error",
        "Не удалось сбросить",
        e instanceof Error ? e.message : undefined,
      );
    } finally {
      setResetting(false);
      setResetOpen(false);
    }
  };

  const items = [
    { to: "/admin/places", label: "Места", icon: "grid", show: true },
    { to: "/admin/collections", label: "Подборки", icon: "layers", show: USE_MOCKS },
    {
      to: "/admin/queue",
      label: "Очередь",
      icon: "shield",
      show: USE_MOCKS && can.queue(me),
      count: queue?.total ?? 0,
    },
    {
      to: "/admin/audit",
      label: "Журнал",
      icon: "history",
      show: USE_MOCKS && can.audit(me),
    },
  ].filter((i) => i.show);

  return (
    <div className="adm-shell">
      <aside className="adm-side">
        <Link to="/admin/places" className="logo">
          <Logo size={24} /> CityVibe
        </Link>
        <nav className="adm-nav" aria-label="Разделы админки">
          {items.map((i) => (
            <NavLink
              key={i.to}
              to={i.to}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <Icon name={i.icon} size={18} /> {i.label}
              {!!i.count && <span className="count tabular">{i.count}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="adm-side-foot">
          <div className="adm-user">
            <span className="adm-avatar">
              {me?.username.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <b>{me?.username}</b>
              <div className="row wrap" style={{ gap: 4 }}>
                <RoleBadges roles={me?.roles ?? []} />
              </div>
            </div>
          </div>
          {USE_MOCKS && can.reset(me) && (
            <button
              className="btn btn-chalk adm-btn-sm"
              onClick={() => setResetOpen(true)}
            >
              <Icon name="history" size={15} /> Сбросить данные
            </button>
          )}
          <button className="btn btn-chalk adm-btn-sm" onClick={logout}>
            <Icon name="logout" size={15} /> Выйти
          </button>
        </div>
      </aside>

      <main className="adm-main">
        <div className="adm-top">
          <span className="crumb">Панель команды</span>
          <span className="grow" />
          <Link to="/" className="btn btn-ghost adm-btn-sm">
            <Icon name="external" size={15} /> Открыть сайт
          </Link>
          <button
            className="adm-icon-btn hide-desktop"
            onClick={logout}
            aria-label="Выйти"
          >
            <Icon name="logout" size={16} />
          </button>
        </div>
        <div className="adm-body">
          <Outlet />
        </div>
      </main>

      <Modal
        open={resetOpen}
        title="Сбросить каталог?"
        onClose={() => setResetOpen(false)}
      >
        <p className="small muted">
          Места, подборки и журнал вернутся к исходному набору. Все сессии будут
          закрыты.
        </p>
        <div
          className="row"
          style={{ justifyContent: "flex-end", marginTop: 16 }}
        >
          <button
            className="btn btn-ghost"
            onClick={() => setResetOpen(false)}
            disabled={resetting}
          >
            Отмена
          </button>
          <button
            className="btn btn-danger"
            onClick={resetDemo}
            disabled={resetting}
          >
            {resetting ? <Spinner size={16} /> : null}Сбросить
          </button>
        </div>
      </Modal>
    </div>
  );
}

function AdminNotFound() {
  return (
    <div className="card empty">
      <Icon name="compass" size={40} />
      <h3>Раздел не найден</h3>
      <p>Проверьте адрес или вернитесь к списку мест.</p>
      <div className="row">
        <Link to="/admin/places" className="btn btn-solid">
          К местам
        </Link>
      </div>
    </div>
  );
}

export default function AdminApp() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route element={<Guard />}>
        <Route element={<AdminLayout />}>
          <Route index element={<Navigate to="places" replace />} />
          <Route path="places" element={<PlacesAdmin />} />
          <Route path="places/new" element={<PlaceEditor create />} />
          <Route path="revisions/place/:revId" element={<PlaceEditor />} />
          {USE_MOCKS && (
            <>
              <Route path="collections" element={<CollectionsAdmin />} />
              <Route path="collections/new" element={<CollectionEditor create />} />
              <Route path="revisions/collection/:revId" element={<CollectionEditor />} />
              <Route path="queue" element={<QueueAdmin />} />
              <Route path="audit" element={<AuditAdmin />} />
            </>
          )}
          <Route path="*" element={<AdminNotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}
