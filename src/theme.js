// 색은 전부 지금 테마의 변수에서 가져온다. 다만 테마 배경은 반투명일 수 있어 불투명하게 바꾸고,
// 글자와 배경이 너무 비슷한 테마(배경 이미지에 기대는 테마)는 배경만 밝게/어둡게 바로잡는다.

function parse(value) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = '#000';
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
    return { rgb: [r, g, b], alpha: a / 255 };
}

function luminance(rgb) {
    const [r, g, b] = rgb.map(v => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (high + 0.05) / (low + 0.05);
}

const css = rgb => `rgb(${rgb.join(', ')})`;

export function applyTheme(dialog) {
    const style = getComputedStyle(document.documentElement);
    const read = name => parse(style.getPropertyValue(name).trim() || '#000');
    const text = read('--SmartThemeBodyColor').rgb;
    const tint = read('--SmartThemeBlurTintColor');
    const lightText = luminance(text) > 0.3;

    let back = tint.rgb;
    if (tint.alpha < 0.05 || contrast(text, back) < 4) {
        const chat = read('--SmartThemeChatTintColor');
        back = chat.alpha >= 0.05 && contrast(text, chat.rgb) >= 4 ? chat.rgb : lightText ? [27, 27, 29] : [248, 248, 248];
    }
    const quote = read('--SmartThemeQuoteColor').rgb;
    const accent = contrast(quote, back) >= 3 ? quote : text;

    dialog.style.setProperty('--lbed-fg', css(text));
    dialog.style.setProperty('--lbed-bg', css(back));
    dialog.style.setProperty('--lbed-accent', css(accent));
    dialog.style.setProperty('--lbed-on-accent', contrast([255, 255, 255], accent) >= contrast([17, 17, 17], accent) ? '#fff' : '#111');
    dialog.style.colorScheme = luminance(back) > 0.3 ? 'light' : 'dark';
}
