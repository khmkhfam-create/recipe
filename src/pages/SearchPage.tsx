// さがす画面(段階2で作る。いまは お知らせだけ)
import { IconSearch } from '../icons';

export function SearchPage() {
  return (
    <div className="page page-with-nav">
      <header className="top-bar">
        <h1 className="app-title">さがす</h1>
      </header>
      <div className="empty">
        <div className="soon-icon">
          <IconSearch size={44} />
        </div>
        <h2>このあと作ります</h2>
        <p>
          料理名・タグでさがす機能と、
          <br />
          手元の材料からさがす機能が 入ります。
        </p>
      </div>
    </div>
  );
}
