// 선택지 자동 색칠 — 색 없는 singleSelect/multipleSelects 선택지에 팔레트를 돌려 가며 입힌다.
// (색 없이 만들면 전부 회색이 되고, 만든 뒤에는 API로 색을 못 바꾼다)
const PALETTE = ['blueLight2', 'greenLight2', 'yellowLight2', 'redLight2', 'purpleLight2', 'cyanLight2', 'orangeLight2', 'pinkLight2', 'tealLight2'];

export function paintChoices(fieldOrFields: any): void {
  const fields = Array.isArray(fieldOrFields) ? fieldOrFields : [fieldOrFields];
  let i = 0;
  for (const f of fields) {
    if (!f || (f.type !== 'singleSelect' && f.type !== 'multipleSelects')) continue;
    const choices = f.options?.choices;
    if (!Array.isArray(choices)) continue;
    for (const c of choices) {
      if (c && typeof c === 'object' && !c.color) c.color = PALETTE[i++ % PALETTE.length];
    }
  }
}
