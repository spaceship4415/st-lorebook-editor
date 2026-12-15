// 로어북 편집기: 휴대폰 한 손 조작을 기준으로 만든 로어북 고르기·편집 화면.
// 데이터는 전부 ST 의 world-info.js 함수로 읽고 저장한다. 기본 로어북 화면은 고치지 않는다.

import { openEditor } from './src/ui.js';
import { takeOverTab } from './src/drawer.js';
import { loadSettings, removeSettings } from './src/settings.js';
import { world_names } from '../../../world-info.js';

function addWandButton() {
    const menu = document.getElementById('extensionsMenu');
    if (!menu) return;
    const container = document.createElement('div');
    container.id = 'lbed_wand_container';
    container.className = 'extension_container';
    container.innerHTML = `
        <div id="lbed_wand_button" class="list-group-item flex-container flexGap5">
            <div class="fa-solid fa-book-atlas extensionsMenuExtensionButton"></div>
            로어북 편집기
        </div>`;
    menu.append(container);
    container.querySelector('#lbed_wand_button').addEventListener('click', () => openEditor());
}

/** 기본 로어북 화면의 책 선택 줄에 여는 버튼을 단다. 고른 책이 있으면 그 책으로 연다 */
function addPanelButton() {
    const anchor = document.getElementById('world_create_button');
    if (!anchor) return;
    const button = document.createElement('div');
    button.id = 'lbed_panel_button';
    button.className = 'menu_button menu_button_icon';
    button.title = '로어북 편집기로 열기';
    button.innerHTML = '<i class="fa-solid fa-book-atlas"></i><span>편집기</span>';
    button.addEventListener('click', () => {
        const value = document.getElementById('world_editor_select')?.value;
        openEditor(value ? world_names[Number(value)] : undefined);
    });
    anchor.before(button);
}

function registerSlashCommand() {
    const { SlashCommandParser, SlashCommand, SlashCommandArgument, ARGUMENT_TYPE } = SillyTavern.getContext();
    if (!SlashCommandParser || !SlashCommand) return;
    SlashCommandParser.addCommandObject(SlashCommand.fromProps({
        name: 'lorebookeditor',
        callback: (_, name) => {
            openEditor(String(name ?? '').trim() || undefined);
            return '';
        },
        unnamedArgumentList: SlashCommandArgument ? [SlashCommandArgument.fromProps({
            description: '바로 열 로어북 이름 (비우면 책 고르기 화면)',
            typeList: [ARGUMENT_TYPE.STRING],
            isRequired: false,
        })] : [],
        helpString: '로어북 편집기를 엽니다.',
    }));
}

/** manifest.json 의 hooks. 확장을 지우면 설정 파일도 지운다 */
export const onDelete = () => removeSettings({ forever: true });
export const onClean = () => removeSettings({ forever: false });

jQuery(() => {
    addWandButton();
    addPanelButton();
    registerSlashCommand();
    takeOverTab(() => openEditor());
    loadSettings();
});
