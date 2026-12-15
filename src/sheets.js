// 시트: 로어북 메뉴, 엔트리 메뉴, 새 로어북, 이동·복사, 그리고 로어북 삭제 확인.

import {
    ctx, bookNames, escapeHtml as esc, activeLinks, allLinks, isGlobal, setGlobal, chatBook, setChatBook,
    currentCharacter, characterLink, setCharacterExtra, checkNewName, createBook, importBook, duplicateBook,
    renameBook, deleteBook, exportBooks, titleOf,
} from './data.js';
import { settings, saveSettings } from './settings.js';
import { openNative } from './drawer.js';
import { icon, menuItem } from './view.js';
import {
    S, $q, root, saver, changed, openSheet, closeSheet, openBook, closeBook, openEntry, leaveEntry,
    renderBooks, renderEntries, removeEntries, entryNode, nextIndex, closeEditor,
} from './ui.js';
import { duplicateWorldInfoEntry, deleteWIOriginalDataValue, getFreeWorldEntryUid, loadWorldInfo, saveWorldInfo } from '../../../../world-info.js';

// ---------- 설정 ----------

export function settingsSheet() {
    const { openFromTab } = settings();
    openSheet('설정', `
        ${menuItem('tab', 'fa-book-atlas', '로어북 탭에서 바로 열기', { on: !!openFromTab, note: openFromTab ? '켜짐 · 위쪽 로어북 탭을 누르면 편집기가 열려요' : '꺼짐 · 위쪽 로어북 탭을 누르면 기본 화면이 열려요' })}
        ${menuItem('native', 'fa-sliders', '기본 로어북 화면 열기', { note: '스캔 깊이, 토큰 예산 같은 전역 설정' })}`, async id => {
        if (id === 'native') {
            if (await closeEditor()) openNative();
            return;
        }
        settings().openFromTab = !openFromTab;
        saveSettings();
        settingsSheet();
    });
}

// ---------- 로어북 메뉴 ----------

// 목록의 ⋮ 에서 부른 작업(fromList)은 끝나도 목록에 그대로 머문다
const MANAGE = {
    async rename(name, fromList) {
        const renamed = await renameBook(name);
        if (!root || bookNames().includes(name)) return;
        saver.touched.delete(name);
        if (S.book !== name) renderBooks();
        else if (renamed && !(fromList && S.view === 'books')) {
            renderBooks();
            await openBook(renamed);
        } else closeBook();
    },
    async duplicate(name, fromList) {
        const copy = await duplicateBook(name);
        if (!root) return;
        renderBooks();
        if (!fromList) await openBook(copy);
        toastr.success(`'${esc(copy)}' 로어북을 만들었어요.`);
    },
    export: name => exportBooks([name]),
    delete: name => removeBooks([name]),
};

export function bookMenu(name, { fromList = false } = {}) {
    const chat = chatBook();
    const character = characterLink(name);
    openSheet(name, `
        <h4>연결</h4>
        ${menuItem('global', 'fa-globe', '전역', { on: isGlobal(name), note: '모든 채팅에서 사용' })}
        ${chat === null ? '' : menuItem('chat', 'fa-comments', '지금 채팅', { on: chat === name, note: chat && chat !== name ? `지금은 '${chat}' 연결됨. 누르면 바뀝니다` : '' })}
        ${character ? menuItem('character', 'fa-user', currentCharacter().name, { on: character.primary || character.extra, note: character.primary ? '카드의 기본 로어북. 캐릭터 화면에서 바꿀 수 있어요' : '추가 로어북으로 연결' }) : ''}
        <h4>관리</h4>
        ${menuItem('rename', 'fa-pen', '이름 바꾸기')}
        ${menuItem('duplicate', 'fa-copy', '복제')}
        ${menuItem('export', 'fa-file-export', '내보내기')}
        ${menuItem('delete', 'fa-trash-can', '삭제', { danger: true })}`, async id => {
        if (MANAGE[id]) {
            closeSheet();
            await saver.flush();
            if (saver.dirty) return void toastr.error('먼저 저장이 끝나야 해요. 다시 시도해 주세요.');
            return MANAGE[id](name, fromList);
        }
        if (id === 'global') setGlobal([name], !isGlobal(name));
        else if (id === 'chat') await setChatBook(chat === name ? '' : name);
        else if (character.primary) return;
        else setCharacterExtra(name, !character.extra);
        if (!root) return;
        renderBooks();
        bookMenu(name, { fromList });
    });
}

/** 여러 권 또는 한 권 삭제. 어딘가에 연결된 책은 이름과 연결된 곳을 보여 준다 */
export async function removeBooks(names) {
    const links = allLinks();
    const used = names.filter(n => links.has(n));
    const list = used.slice(0, 8).map(n => `<li>${esc(n)} <small>(${esc(links.get(n).slice(0, 3).join(', '))})</small></li>`).join('');
    const warning = used.length ? `<p>지금 연결된 책이 있어요.</p><ul class="justifyLeft">${list}${used.length > 8 ? `<li>외 ${used.length - 8}권</li>` : ''}</ul>` : '';
    const ok = await ctx().Popup.show.confirm(
        names.length === 1 ? `'${esc(names[0])}' 로어북을 삭제할까요?` : `로어북 ${names.length}권을 삭제할까요?`,
        `${warning}<p>되돌릴 수 없습니다.</p>`,
        { okButton: '삭제', cancelButton: '취소' });
    if (!ok || !root) return;
    await saver.flush();
    const failed = [];
    for (const name of names) {
        if (await deleteBook(name)) saver.touched.delete(name);
        else failed.push(name);
    }
    if (!root) return;
    S.pickBooks = null;
    if (S.book && !bookNames().includes(S.book)) closeBook();
    else renderBooks();
    if (failed.length) toastr.error(`${failed.length}권을 삭제하지 못했습니다.`);
    else toastr.success(`${names.length}권을 삭제했어요.`);
}

// ---------- 새 로어북 ----------

export function newBookSheet(name = '') {
    const character = currentCharacter();
    const chat = chatBook();
    const radio = (id, label, note = '') => `<label class="lbed-menu"><input type="radio" name="link" value="${id}" ${id ? '' : 'checked'}><span>${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</span></label>`;
    openSheet('새 로어북', `
        <form class="lbed-form">
            <label class="lbed-field"><span>이름</span><input type="text" class="lbed-input" name="book" value="${esc(name)}" autocomplete="off" enterkeyhint="done"></label>
            <p class="lbed-error" role="alert"></p>
            <h4>만든 뒤 연결할 곳</h4>
            ${radio('', '연결 안 함')}
            ${chat === null ? '' : radio('chat', '지금 채팅', chat ? `지금 연결된 '${chat}' 대신 연결` : '')}
            ${character ? radio('character', character.name, '추가 로어북으로 연결') : ''}
            ${radio('global', '전역', '모든 채팅에서 사용')}
            <div class="lbed-buttons">
                <label class="lbed-secondary">${icon('fa-file-import')}파일 가져오기<input type="file" accept=".json,.lorebook,.png" hidden></label>
                <button type="submit" class="lbed-primary">만들고 열기</button>
            </div>
        </form>`);
    const form = $q('.lbed-form');
    const input = form.elements.book;
    const error = form.querySelector('.lbed-error');
    input.focus();
    input.addEventListener('input', () => error.textContent = '');

    const finish = async book => {
        const to = form.elements.link.value;
        if (to === 'global') setGlobal([book], true);
        else if (to === 'chat') await setChatBook(book);
        else if (to === 'character') setCharacterExtra(book, true);
        if (!root) return;
        closeSheet();
        Object.assign(S, { q: '', filter: 'all', deep: false });
        $q('[data-act="book-search"]').value = '';
        renderBooks({ keepScroll: false });
        await openBook(book);
    };

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const submit = form.querySelector('[type="submit"]');
        if (submit.disabled) return;
        submit.disabled = true;
        try {
            const checked = await checkNewName(input.value);
            if (checked.error) {
                error.textContent = checked.error;
                input.focus();
                return;
            }
            if (!await createBook(checked.name)) throw new Error(`만든 책이 목록에 없습니다: ${checked.name}`);
            await finish(checked.name);
        } catch (reason) {
            console.error('[Lorebook Editor] 로어북 만들기 실패', reason);
            toastr.error('로어북을 만들지 못했습니다.');
        } finally {
            submit.disabled = false;
        }
    });

    form.querySelector('[type="file"]').addEventListener('change', async event => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        await saver.flush();
        const book = await importBook(file);
        if (!root) return;
        if (book) await finish(book);
        else renderBooks();
    });
}

// ---------- 엔트리 메뉴와 이동 ----------

export function entryMenu(uid, { fromList = false } = {}) {
    openSheet(titleOf(S.data.entries[uid]), `
        ${menuItem('duplicate', 'fa-copy', '복제')}
        ${menuItem('move', 'fa-right-left', '다른 로어북으로 이동·복사')}
        ${menuItem('delete', 'fa-trash-can', '삭제', { danger: true })}`, id => {
        closeSheet();
        if (id === 'move') return moveSheet([uid]);
        if (id === 'delete') return removeEntries([uid]);
        const index = nextIndex(S.data);
        const copy = duplicateWorldInfoEntry(S.data, uid);
        if (!copy) return;
        copy.displayIndex = index;
        if (copy.comment) copy.comment += ' (복사본)';
        changed();
        renderEntries();
        if (fromList) entryNode(copy.uid)?.scrollIntoView({ block: 'center' });
        else openEntry(copy.uid);
    });
}

export function moveSheet(uids) {
    const targets = bookNames().filter(n => n !== S.book);
    if (!targets.length) return void toastr.info('옮길 다른 로어북이 없어요.');
    const active = activeLinks();
    const { recent } = settings();
    targets.sort((a, b) => active.has(b) - active.has(a) || (recent[b] ?? 0) - (recent[a] ?? 0) || a.localeCompare(b, undefined, { numeric: true }));
    const list = query => targets.filter(n => n.toLowerCase().includes(query.trim().toLowerCase()))
        .map(n => menuItem(n, active.has(n) ? 'fa-book-open' : 'fa-book', n)).join('') || '<p class="lbed-note">맞는 로어북이 없어요.</p>';
    openSheet(`엔트리 ${uids.length}개 보내기`, `
        <div class="lbed-segment"><label><input type="radio" name="lbed-mode" value="move" checked><span>이동</span></label><label><input type="radio" name="lbed-mode" value="copy"><span>복사</span></label></div>
        <input type="search" class="lbed-input" placeholder="받을 로어북 검색" aria-label="받을 로어북 검색">
        <div class="lbed-targets">${list('')}</div>`, async target => {
        const copyOnly = $q('[name="lbed-mode"]:checked').value === 'copy';
        closeSheet();
        await moveEntries(uids, target, copyOnly);
    });
    $q('.lbed-sheet [type="search"]').addEventListener('input', event => $q('.lbed-targets').innerHTML = list(event.target.value));
}

async function moveEntries(uids, target, copyOnly) {
    const data = await loadWorldInfo(target);
    if (!data?.entries) return void toastr.error('받을 로어북을 읽지 못했습니다.');
    let index = nextIndex(data);
    for (const uid of uids) {
        const entry = structuredClone(S.data.entries[uid]);
        entry.uid = getFreeWorldEntryUid(data);
        entry.displayIndex = index++;
        data.entries[entry.uid] = entry;
    }
    // 받는 책이 먼저 저장된 다음에만 원래 책에서 뺀다
    await saveWorldInfo(target, data, true);
    saver.touched.add(target);
    if (!root) return;
    if (!copyOnly) {
        for (const uid of uids) {
            delete S.data.entries[uid];
            deleteWIOriginalDataValue(S.data, uid);
        }
        if (uids.includes(S.uid)) leaveEntry();
        changed();
        await saver.flush();
        if (!root) return;
    }
    S.pickEntries = null;
    renderEntries();
    renderBooks();
    toastr.success(`엔트리 ${uids.length}개를 '${esc(target)}' 로어북으로 ${copyOnly ? '복사' : '이동'}했어요.`);
}
