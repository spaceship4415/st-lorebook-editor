// 화면 조각을 만드는 작은 도우미. 아이콘은 테마의 버튼 글꼴에 깨지지 않게 늘 자식 <i> 에 둔다.

import { escapeHtml as esc } from './data.js';

export const icon = name => `<i class="fa-solid ${name}" aria-hidden="true"></i>`;

/** 선택 모드의 체크 상자 */
export const checkbox = on => on ? icon('fa-square-check') : '<span class="lbed-box"></span>';

export const iconButton = (act, name, label, extra = '') =>
    `<button type="button" class="lbed-ib" data-act="${act}" aria-label="${label}" title="${label}" ${extra}>${icon(name)}</button>`;

export const toggle = (attrs, on, label) =>
    `<label class="lbed-toggle" title="${esc(label)}"><input type="checkbox" ${attrs} ${on ? 'checked' : ''} aria-label="${esc(label)}"><span></span></label>`;

export const chips = (items, current, act) => items.map(([id, label]) =>
    `<button type="button" class="lbed-chip" data-act="${act}" data-id="${id}" aria-pressed="${id === current}">${label}</button>`).join('');

export const options = (items, current) => items.map(([id, label]) =>
    `<option value="${esc(id)}" ${String(id) === String(current) ? 'selected' : ''}>${esc(label)}</option>`).join('');

export const menuItem = (id, name, label, { on, danger, note } = {}) =>
    `<button type="button" class="lbed-menu ${danger ? 'lbed-danger' : ''}" data-menu="${esc(id)}" ${on === undefined ? '' : `aria-pressed="${on}"`}>${icon(name)}<span>${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</span>${on ? icon('fa-check') : ''}</button>`;

export const avatar = file => file && file !== 'none'
    ? `<img class="lbed-avatar" src="/thumbnail?type=avatar&amp;file=${encodeURIComponent(file)}" alt="" loading="lazy">`
    : `<span class="lbed-avatar">${icon('fa-user')}</span>`;

/** 찾는 말을 표시한다. 이스케이프는 조각마다 한다 */
export function mark(text, query) {
    const source = String(text ?? '');
    const at = query ? source.toLowerCase().indexOf(query.toLowerCase()) : -1;
    if (at < 0) return esc(source);
    return `${esc(source.slice(0, at))}<mark>${esc(source.slice(at, at + query.length))}</mark>${esc(source.slice(at + query.length))}`;
}

export function snippet(text, query) {
    const flat = String(text ?? '').replace(/\s+/g, ' ');
    const from = Math.max(0, flat.toLowerCase().indexOf(query.toLowerCase()) - 14);
    return (from ? '…' : '') + mark(flat.slice(from, from + 120), query);
}
