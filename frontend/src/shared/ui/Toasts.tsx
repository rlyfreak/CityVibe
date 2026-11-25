/* Тосты: обратная связь + одно действие (undo после скрытия карточки). */
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "./icons";

interface ToastAction {
  label: string;
  run: () => void;
}
interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  title: string;
  text?: string;
  action?: ToastAction;
}
const ToastCtx = createContext<{
  push: (
    kind: Toast["kind"],
    title: string,
    text?: string,
    action?: ToastAction,
  ) => void;
}>({ push: () => {} });
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);
  const push = useCallback(
    (
      kind: Toast["kind"],
      title: string,
      text?: string,
      action?: ToastAction,
    ) => {
      const id = ++idRef.current;
      setToasts((t) => [...t.slice(-3), { id, kind, title, text, action }]); // не больше 4 одновременно
      setTimeout(
        () => setToasts((t) => t.filter((x) => x.id !== id)),
        action ? 9000 : kind === "error" ? 8000 : 5000,
      );
    },
    [],
  );
  const close = (id: number) => setToasts((x) => x.filter((y) => y.id !== id));
  return (
    <ToastCtx.Provider value={{ push }}>
      {children}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} role="status">
            <Icon
              name={
                t.kind === "success"
                  ? "check"
                  : t.kind === "error"
                    ? "alert"
                    : "info"
              }
              size={18}
            />
            <div className="grow">
              <b>{t.title}</b>
              {t.text && <p>{t.text}</p>}
              {t.action && (
                <button
                  className="toast-act"
                  onClick={() => {
                    t.action!.run();
                    close(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
            <button
              onClick={() => close(t.id)}
              aria-label="Закрыть уведомление"
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
