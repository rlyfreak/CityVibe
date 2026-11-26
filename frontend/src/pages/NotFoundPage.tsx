/* 404: общий, для снятого места и для пустой подборки.
   Класс кнопки — btn-solid: варианта btn-night в палитре нет. */
import { Link } from "react-router-dom";
import { EmptyState } from "../shared/ui/bits";

export default function NotFoundPage({
  place = false,
  collection = false,
}: {
  place?: boolean;
  collection?: boolean;
}) {
  const title = place
    ? "Место недоступно"
    : collection
      ? "Подборка недоступна"
      : "Страница не найдена";
  const text = place
    ? "Карточку сняли с публикации или ссылка устарела."
    : collection
      ? "Подборка скрыта или все её места недоступны."
      : "Такой страницы нет.";
  return (
    <div className="container" style={{ paddingTop: 32, maxWidth: 640 }}>
      <EmptyState
        icon={place ? "eye-off" : "compass"}
        title={title}
        text={text}
      >
        <Link to="/places" className="btn btn-solid">
          К каталогу
        </Link>
        {collection ? (
          <Link to="/collections" className="btn btn-ghost">
            Все подборки
          </Link>
        ) : (
          <Link to="/" className="btn btn-ghost">
            На главную
          </Link>
        )}
      </EmptyState>
    </div>
  );
}
