// さがす画面:名前・タグでさがす / 手元の材料からさがす
import { useEffect, useMemo, type ReactNode } from 'react';
import { Chip, RecipeImage } from '../components';
import { IconCheck, IconClose, IconSearch } from '../icons';
import { buttonGroups, collectTags } from '../ingredients';
import { go } from '../router';
import { extraIngredients, ingredientKey, searchByIngredients, searchByText } from '../search';
import { getSearchScroll, saveSearchScroll, useSearchState, type SearchState } from '../searchState';
import { useStore } from '../store';
import type { Recipe } from '../types';

export function SearchPage() {
  const { recipes } = useStore();
  const [s, update] = useSearchState();
  const ready = recipes !== null;

  useEffect(() => {
    if (!ready) return;
    window.scrollTo(0, getSearchScroll());
    const onScroll = () => saveSearchScroll(window.scrollY);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [ready]);

  const setMode = (mode: SearchState['mode']) => {
    saveSearchScroll(0);
    window.scrollTo(0, 0);
    update({ mode });
  };

  return (
    <div className={`page page-with-nav${s.mode === 'ingredients' && s.picking ? ' page-with-float' : ''}`}>
      <header className="top-bar">
        <h1 className="app-title">さがす</h1>
      </header>

      <div className="seg" role="tablist" aria-label="さがし方">
        <button type="button" role="tab" aria-selected={s.mode === 'text'} className={`seg-btn${s.mode === 'text' ? ' seg-on' : ''}`} onClick={() => setMode('text')}>
          名前・タグ
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={s.mode === 'ingredients'}
          className={`seg-btn${s.mode === 'ingredients' ? ' seg-on' : ''}`}
          onClick={() => setMode('ingredients')}
        >
          材料から
        </button>
      </div>

      {recipes === null ? (
        <p className="loading">読みこみ中…</p>
      ) : s.mode === 'text' ? (
        <TextSearch recipes={recipes} s={s} update={update} />
      ) : (
        <IngredientSearch recipes={recipes} s={s} update={update} />
      )}
    </div>
  );
}

type Props = { recipes: Recipe[]; s: SearchState; update: (p: Partial<SearchState>) => void };

/* ---------- 名前・タグでさがす ---------- */

function TextSearch({ recipes, s, update }: Props) {
  const tags = useMemo(() => collectTags(recipes), [recipes]);
  const results = useMemo(() => searchByText(recipes, s.query, s.tags), [recipes, s.query, s.tags]);
  const searching = s.query.trim() !== '' || s.tags.length > 0;

  const toggleTag = (t: string) => update({ tags: s.tags.includes(t) ? s.tags.filter((x) => x !== t) : [...s.tags, t] });

  return (
    <div className="search">
      <div className="search-box">
        <IconSearch size={22} />
        <input
          type="search"
          value={s.query}
          placeholder="料理名やタグ（例：カレー、お弁当）"
          onChange={(e) => update({ query: e.target.value })}
          enterKeyHint="search"
          aria-label="料理名やタグ"
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        {s.query && (
          <button type="button" className="search-clear" onClick={() => update({ query: '' })} aria-label="入力を消す">
            <IconClose size={20} />
          </button>
        )}
      </div>

      {tags.length > 0 && (
        <div className="chip-group">
          <h3>タグでしぼる</h3>
          <div className="chips">
            {tags.map((t) => (
              <Chip key={t} label={`#${t}`} selected={s.tags.includes(t)} onClick={() => toggleTag(t)} />
            ))}
          </div>
        </div>
      )}

      {!searching ? (
        <Hint>
          料理名やタグで さがせます。
          <br />
          ひらがなとカタカナは、
          <br />
          どちらで入れても見つかります。
          <br />
          漢字は、登録したときと
          <br />
          同じ漢字で入れてください。
        </Hint>
      ) : results.length === 0 ? (
        <Hint>見つかりませんでした。ほかの言葉で ためしてみてください。</Hint>
      ) : (
        <>
          <p className="result-count">{results.length}品 見つかりました</p>
          <ul className="result-list">
            {results.map((r) => (
              <li key={r.id}>
                <ResultRow recipe={r}>
                  {r.tags.length > 0 && <span className="row-tags">{r.tags.map((t) => `#${t}`).join(' ')}</span>}
                </ResultRow>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ---------- 材料からさがす ---------- */

function IngredientSearch({ recipes, s, update }: Props) {
  const { customIngredients, hiddenIngredients } = useStore();
  const results = useMemo(() => searchByIngredients(recipes, s.have), [recipes, s.have]);
  const groups = useMemo(() => {
    const g = buttonGroups(customIngredients, hiddenIngredients);
    const extra = extraIngredients(recipes, g.flatMap((x) => x.items));
    return extra.length ? [...g, { group: 'レシピにある そのほかの材料', items: extra }] : g;
  }, [customIngredients, hiddenIngredients, recipes]);
  const noIngredients = recipes.every((r) => r.ingredients.length === 0);

  const has = (i: string) => s.have.some((x) => ingredientKey(x) === ingredientKey(i));
  const toggle = (i: string) =>
    update({ have: has(i) ? s.have.filter((x) => ingredientKey(x) !== ingredientKey(i)) : [...s.have, i] });
  const showResults = () => {
    saveSearchScroll(0);
    window.scrollTo(0, 0);
    update({ picking: false });
  };
  const pickAgain = () => {
    saveSearchScroll(0);
    window.scrollTo(0, 0);
    update({ picking: true });
  };

  if (noIngredients) {
    return (
      <div className="search">
        <Hint>
          まだ、主な材料を登録したレシピがありません。
          <br />
          レシピの「主な材料」を選んでおくと、ここで さがせます。
        </Hint>
      </div>
    );
  }

  if (!s.picking && s.have.length > 0) {
    return (
      <div className="search">
        <section className="have-box">
          <h2>手元の材料</h2>
          <ul className="tag-list">
            {s.have.map((i) => (
              <li key={i} className="pill pill-green">
                {i}
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-sub btn-full" onClick={pickAgain}>
            材料をえらびなおす
          </button>
        </section>

        {results.length === 0 ? (
          <Hint>合うレシピがありませんでした。材料をえらびなおしてみてください。</Hint>
        ) : (
          <>
            <p className="result-count">合う材料が多い順に {results.length}品</p>
            <ul className="result-list">
              {results.map(({ recipe, matched, missing }) => (
                <li key={recipe.id}>
                  <ResultRow recipe={recipe}>
                    <span className="match-badge">
                      そろっている {matched.length}/{matched.length + missing.length}
                    </span>
                    {missing.length === 0 ? (
                      <span className="all-ok">
                        <IconCheck size={16} />
                        全部そろっています
                      </span>
                    ) : (
                      <span className="missing">あと必要：{missing.join('、')}</span>
                    )}
                  </ResultRow>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="search-note">主な材料を登録していないレシピは、ここには出ません。</p>
      </div>
    );
  }

  return (
    <div className="search">
      <p className="search-lead">手元にある材料を タップしてください。</p>
      {s.have.length > 0 && (
        <div className="have-selected">
          <ul className="selected-list" aria-label="選んだ材料">
            {s.have.map((i) => (
              <li key={i}>
                <button type="button" className="pill pill-remove" onClick={() => toggle(i)} aria-label={`${i} をはずす`}>
                  {i}
                  <IconClose size={16} />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="text-btn" onClick={() => update({ have: [] })}>
            全部はずす
          </button>
        </div>
      )}
      {groups.map((g) => (
        <div key={g.group} className="chip-group">
          <h3>{g.group}</h3>
          <div className="chips">
            {g.items.map((i) => (
              <Chip key={i} label={i} selected={has(i)} onClick={() => toggle(i)} />
            ))}
          </div>
        </div>
      ))}

      <div className="float-action">
        <button type="button" className="btn btn-main btn-full" onClick={showResults} disabled={s.have.length === 0}>
          {s.have.length === 0
            ? '材料をえらんでください'
            : results.length === 0
              ? '合うレシピがありません'
              : `けっかを見る（${results.length}品）`}
        </button>
      </div>
    </div>
  );
}

/* ---------- 共通の部品 ---------- */

function ResultRow({ recipe, children }: { recipe: Recipe; children?: ReactNode }) {
  return (
    <button type="button" className="row-card" onClick={() => go(`/r/${encodeURIComponent(recipe.id)}`)}>
      <RecipeImage blob={recipe.thumb ?? recipe.photo} name={recipe.name} className="row-photo" />
      <span className="row-body">
        <span className="row-name">{recipe.name}</span>
        {children}
      </span>
    </button>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="hint-card">{children}</p>;
}
