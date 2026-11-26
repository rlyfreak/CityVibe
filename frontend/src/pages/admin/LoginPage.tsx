/* Вход: GET /auth/csrf → POST /auth/login с X-CSRF-TOKEN → cookie-сессия.
   Список аккаунтов берётся из утверждённого users.json (mock-режим).
   Пароль на стенде равен логину — в фиксе паролей нет. */
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../../shared/api/client";
import { ERR } from "../../shared/api/types";
import { useDemoAccounts } from "../../shared/api/admin";
import { Icon, Logo } from "../../shared/ui/icons";
import { Field, Spinner } from "../../shared/ui/bits";
import { ROLE_LABEL } from "../../shared/ui/adminBits";

export default function LoginPage() {
  const nav = useNavigate();
  const loc = useLocation();
  const qc = useQueryClient();
  const { data: accounts } = useDemoAccounts();
  const from = (loc.state as { from?: string } | null)?.from ?? "/admin/places";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!username || !password) {
      setError("Введите логин и пароль");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.login(username.trim(), password);
      qc.clear();
      nav(from, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(
          err.is(ERR.RATE)
            ? "Слишком много попыток. Подождите минуту и попробуйте снова."
            : err.is(ERR.CSRF)
              ? "CSRF-токен устарел. Повторите вход — токен обновится автоматически."
              : err.userMessage,
        );
      } else setError("Не удалось связаться с сервером");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adm-login">
      <section className="adm-login-art">
        <Link to="/" className="logo">
          <Logo /> CityVibe
        </Link>
        <h1>
          Админ-панель:
          <br />
          каталог, проверка,
          <br />
          публикация
        </h1>
        {/* <p>
          Редактор ведёт карточку от черновика до публикации,
          администратор дополнительно видит журнал действий и сбрасывает
          демо-данные.
        </p> */}
        <div className="adm-roles">
          <div className="adm-role">
            <Icon name="brush" size={18} />
            <div>
              <b>Редактор</b>
              <span>
                Готовит и публикует карточки, скрывает и возвращает их
              </span>
            </div>
          </div>
          <div className="adm-role">
            <Icon name="shield" size={18} />
            <div>
              <b>Модератор</b>
              <span>То же и очередь проверки</span>
            </div>
          </div>
          <div className="adm-role">
            <Icon name="sliders" size={18} />
            <div>
              <b>Админ</b>
              <span>Все права, удаление и журнал действий</span>
            </div>
          </div>
        </div>
        <svg
          viewBox="0 0 600 120"
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            opacity: 0.22,
          }}
          aria-hidden="true"
        >
          <path d="M0 90 Q 150 40 300 80 T 600 70 V120 H0 Z" fill="#f2eee2" />
          <path
            d="M40 80 C 200 30, 400 100, 560 50"
            fill="none"
            stroke="#df8aa7"
            strokeWidth="3"
            strokeDasharray="2 12"
            strokeLinecap="round"
          />
        </svg>
      </section>
      <section className="adm-login-form">
        <form className="card adm-login-card" onSubmit={submit}>
          <div>
            <h2
              style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-.02em" }}
            >
              Вход для команды
            </h2>
            {/* <p className="small muted">
              Cookie-сессия и CSRF по контракту v1. Токены не сохраняются в
              браузере.
            </p> */}
          </div>
          <Field label="Логин">
            <input
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              placeholder="demo-editor"
            />
          </Field>
          <Field label="Пароль" error={error}>
            <input
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="••••••••"
            />
          </Field>
          <button
            className="btn btn-primary btn-block"
            type="submit"
            disabled={busy}
          >
            {busy ? (
              <Spinner size={16} />
            ) : (
              <Icon name="arrow-right" size={16} />
            )}{" "}
            Войти
          </button>
          {!!accounts?.length && (
            <div>
              <span className="overline">
                Аккаунты — пароль совпадает с логином
              </span>
              <div className="adm-demo-acc" style={{ marginTop: 8 }}>
                {accounts.map((a) => (
                  <button
                    type="button"
                    key={a.id}
                    onClick={() => {
                      setUsername(a.username);
                      setPassword(a.username);
                      setError("");
                    }}
                  >
                    <Icon name="user" size={15} />
                    {a.roles.map((r) => ROLE_LABEL[r] ?? r).join(", ")}
                    <code>{a.username}</code>
                  </button>
                ))}
              </div>
            </div>
          )}
          <Link to="/" className="backlink">
            <Icon name="chevron-left" size={16} /> Вернуться на сайт
          </Link>
        </form>
      </section>
    </div>
  );
}
