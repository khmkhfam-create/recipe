// 材料とタグを、ボタンのタップで選ぶ部品
import { useState } from 'react';
import { Chip } from './components';
import { IconClose, IconPlus } from './icons';
import { buttonGroups, isDefaultIngredient } from './ingredients';
import { useStore } from './store';
import { addUnique, normalize } from './text';

function toggle(list: string[], item: string): string[] {
  const v = normalize(item);
  return list.some((x) => normalize(x) === v) ? list.filter((x) => normalize(x) !== v) : [...list, item];
}

function has(list: string[], item: string): boolean {
  const v = normalize(item);
  return list.some((x) => normalize(x) === v);
}

/** 選んだものを ならべる(× で はずせる) */
function SelectedList({ items, prefix = '', onRemove }: { items: string[]; prefix?: string; onRemove: (i: string) => void }) {
  if (items.length === 0) return null;
  return (
    <ul className="selected-list" aria-label="選んだもの">
      {items.map((i) => (
        <li key={i}>
          <button type="button" className="pill pill-remove" onClick={() => onRemove(i)} aria-label={`${i} をはずす`}>
            {prefix}
            {i}
            <IconClose size={16} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** 文字を入れて「追加」する欄 */
function AddBox({ placeholder, onAdd }: { placeholder: string; onAdd: (text: string) => void }) {
  const [text, setText] = useState('');
  const add = () => {
    if (!normalize(text)) return;
    onAdd(text);
    setText('');
  };
  return (
    <div className="add-box">
      <input
        type="text"
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add();
          }
        }}
        enterKeyHint="done"
      />
      <button type="button" className="btn btn-sub" onClick={add} disabled={!normalize(text)}>
        <IconPlus size={20} />
        追加
      </button>
    </div>
  );
}

export function IngredientPicker({ selected, onChange }: { selected: string[]; onChange: (list: string[]) => void }) {
  const { customIngredients, hiddenIngredients, setCustomIngredients } = useStore();
  const groups = buttonGroups(customIngredients, hiddenIngredients);

  const addNew = (text: string) => {
    const v = normalize(text);
    // はじめからあるもの以外は、次から ボタンで選べるようにする
    if (!isDefaultIngredient(v)) void setCustomIngredients(addUnique(customIngredients, v));
    onChange(addUnique(selected, v));
  };

  return (
    <div className="picker">
      <SelectedList items={selected} onRemove={(i) => onChange(toggle(selected, i))} />
      {groups.map((g) => (
        <div key={g.group} className="chip-group">
          <h3>{g.group}</h3>
          <div className="chips">
            {g.items.map((i) => (
              <Chip key={i} label={i} selected={has(selected, i)} onClick={() => onChange(toggle(selected, i))} />
            ))}
          </div>
        </div>
      ))}
      <AddBox placeholder="ほかの材料（例：れんこん）" onAdd={addNew} />
    </div>
  );
}

export function TagPicker({ selected, choices, onChange }: { selected: string[]; choices: string[]; onChange: (list: string[]) => void }) {
  const addNew = (text: string) => {
    // 「#お弁当 #時短」「お弁当、時短」のように いくつか入れても 分ける
    let list = selected;
    for (const t of text.split(/[\s,、#＃]+/)) list = addUnique(list, t);
    onChange(list);
  };
  return (
    <div className="picker">
      <SelectedList items={selected} prefix="#" onRemove={(t) => onChange(toggle(selected, t))} />
      <div className="chips">
        {choices.map((t) => (
          <Chip key={t} label={t} selected={has(selected, t)} onClick={() => onChange(toggle(selected, t))} />
        ))}
      </div>
      <AddBox placeholder="新しいタグ（例：おもてなし）" onAdd={addNew} />
    </div>
  );
}
