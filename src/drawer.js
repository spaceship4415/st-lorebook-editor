// ST 위쪽 막대의 로어북 탭과 편집기를 잇는다.

import { settings } from './settings.js';

const isNativeOpen = () => document.getElementById('WorldInfo')?.classList.contains('openDrawer');

/** 열려 있는 ST 탭을 닫는다. 편집기를 닫으면 바로 채팅이 보이게. 사용자가 잠가 둔 탭은 건드리지 않는다 */
export function closeDrawers() {
    for (const drawer of document.querySelectorAll('.openDrawer:not(.pinnedOpen)')) {
        drawer.classList.replace('openDrawer', 'closedDrawer');
        drawer.closest('.drawer')?.querySelector('.drawer-icon')?.classList.replace('openIcon', 'closedIcon');
    }
}

/** 기본 로어북 화면을 연다. ST 는 바깥을 누른 클릭으로 탭을 닫으므로, 지금 클릭이 끝난 다음에 연다 */
export function openNative() {
    setTimeout(() => {
        if (!isNativeOpen()) $('#WIDrawerIcon').trigger('click');
    }, 0);
}

/**
 * 로어북 탭을 누르면 기본 화면 대신 편집기를 연다.
 * ST 와 다른 확장이 코드로 누르는 경우(캐릭터 화면에서 연결된 책 열기 등)는 기본 화면이 필요하므로 그대로 둔다.
 */
export function takeOverTab(open) {
    document.querySelector('#WI-SP-button > .drawer-toggle')?.addEventListener('click', event => {
        if (!event.isTrusted || !settings().openFromTab || isNativeOpen()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        open();
    }, { capture: true });
}
