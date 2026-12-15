// ST 의 로어북 전역 설정. 값은 ST 것이고 여기에는 따로 저장하지 않는다.
// 기본 화면의 입력칸에 값을 넣고 ST 가 듣는 이벤트를 보내, 검사와 저장을 전부 ST 에 맡긴다.

// on: ST 가 그 칸에서 듣는 이벤트
export const GLOBAL_FIELDS = [
    { title: '키워드 찾기' },
    { id: 'world_info_depth', label: '스캔 깊이', note: '키워드를 찾을 최근 메시지 수', min: 0, max: 1000 },
    { id: 'world_info_case_sensitive', label: '대소문자 구분', note: '켜면 Alex 와 alex 를 다르게 봄' },
    { id: 'world_info_match_whole_words', label: '단어 전체 일치', note: '켜면 alex 로 alexander 를 찾지 않음. 한글에는 거의 영향 없음' },
    { id: 'world_info_include_names', label: '이름도 검색', note: '메시지를 보낸 사람 이름에서도 키워드를 찾음' },
    { title: '토큰 한도' },
    { id: 'world_info_budget', label: '컨텍스트 비율', note: '로어북이 쓸 수 있는 최대 %', min: 1, max: 100 },
    { id: 'world_info_budget_cap', label: '최대 토큰', note: '0이면 비율만 따름', min: 0, max: 65536 },
    { id: 'world_info_overflow_alert', label: '한도를 넘으면 알림', on: 'change' },
    { title: '재귀' },
    { id: 'world_info_recursive', label: '재귀 스캔', note: '발동한 엔트리 내용에서도 키워드를 찾음' },
    { id: 'world_info_max_recursion_steps', label: '최대 재귀 단계', note: '0은 제한 없음, 1은 재귀 안 함', min: 0, max: 10 },
    { title: '발동과 순서' },
    { id: 'world_info_min_activations', label: '최소 발동 수', note: '0은 안 씀. 최대 재귀 단계와 함께 못 써서 한쪽을 정하면 다른 쪽은 0이 됨', min: 0, max: 100 },
    { id: 'world_info_min_activations_depth_max', label: '최소 발동용 최대 깊이', note: '0은 제한 없음', min: 0, max: 100 },
    { id: 'world_info_use_group_scoring', label: '그룹 점수 사용', note: '그룹에서 키워드가 많이 맞은 엔트리만 남김', on: 'change' },
    { id: 'world_info_character_strategy', label: '삽입 전략', on: 'change', items: [['0', '순서대로 섞기'], ['1', '캐릭터 로어북 먼저'], ['2', '전역 로어북 먼저']] },
];

const native = id => document.getElementById(id);

export function getGlobal(id) {
    const el = native(id);
    if (!el) return null;
    if (el.type === 'checkbox') return el.checked;
    return el.tagName === 'SELECT' ? el.value : Number(el.value);
}

export function setGlobalValue(id, value) {
    const el = native(id);
    if (!el) return;
    if (el.type === 'checkbox') el.checked = value;
    else el.value = String(value);
    $(el).trigger(GLOBAL_FIELDS.find(f => f.id === id).on ?? 'input');
}
