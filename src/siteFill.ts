// 取りこみ係から もらった レシピを、登録の画面や くわしい画面に 入れる形に する
import { makePhotos } from './image';
import { findIngredients } from './search';
import { fetchSiteRecipe, fillFromSite, siteErrorMessage, siteImageBlob, type Fetcher } from './siteRecipe';
import type { PhotoSet } from './types';

export interface SiteFill {
  /** サイトの 料理名(なければ 空) */
  name: string;
  /** 空の欄に 入れる 材料と作り方 */
  patch: { ingredientsText?: string; steps?: string };
  /** サイトの 写真(たのまれて、取れたときだけ) */
  photo: PhotoSet | null;
  /** 材料と作り方の お知らせ(入れなかったときの わけ) */
  textNote: string;
}

/** 取りこみ係に ページを 読んでもらい、入れるものを そろえる */
export async function loadSiteFill(
  f: Fetcher,
  pageUrl: string,
  site: string,
  current: { ingredientsText?: string; steps?: string },
  wantPhoto: boolean,
): Promise<{ ok: true; fill: SiteFill } | { ok: false; message: string }> {
  const res = await fetchSiteRecipe(f, pageUrl);
  if (!res.ok) return { ok: false, message: siteErrorMessage(res.error, res.status, site) };
  const t = fillFromSite(res.recipe, site, current);
  let photo: PhotoSet | null = null;
  if (wantPhoto && res.recipe.image) {
    try {
      photo = { ...(await makePhotos(siteImageBlob(res.recipe.image))), from: 'site' };
    } catch {
      // 写真が 読めなくても、文は 入れる
    }
  }
  return { ok: true, fill: { name: res.recipe.name, patch: t.patch, photo, textNote: t.note } };
}

/** 「〇〇から、料理名・材料と作り方・写真を入れました。」 */
export function siteFillNote(site: string, parts: string[]): string {
  return `${site || 'サイト'}から、${parts.join('・')}を入れました。ちがうところは 直してください。`;
}

/** 主な材料が まだ ないときだけ、材料の文から 見つけたものを えらぶ(なければ null) */
export function pickMainIngredients(current: string[], text: string | undefined, buttons: string[]): string[] | null {
  if (current.length > 0 || !text?.trim()) return null;
  const found = findIngredients(text, buttons);
  return found.length ? found : null;
}
