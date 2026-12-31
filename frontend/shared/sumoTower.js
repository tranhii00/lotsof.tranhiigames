// The tower played alone: one match after another against computer players, each floor with an arena and a twist.
// First to two rounds. Three lost rounds end the climb; stars: 3 without a loss, one less for each.

const f = (id, style, skill, more = {}) => ({ id, style, skill, ...more });

/** foes: avatar, style (shared/sumoBot.js), skill, big: seconds it begins as a giant. gang: they do not fight each other. Only ever add at the end: saved stars go by number. */
export const FLOORS = [
  { name: 'Khởi động', map: 'ice', items: false, foes: [f('duck', 'rusher', 0.1)], tip: 'Chạm HÚC để lao tới. Giữ lâu rồi thả thì húc mạnh hơn.' },
  { name: 'Học cách thủ', map: 'ice', items: false, foes: [f('cat', 'charger', 0.25)], tip: 'Thấy Mèo tụ lực thì bấm THỦ đúng lúc nó lao tới.' },
  { name: 'Đồ rơi từ trời', map: 'clover', items: true, foes: [f('frog', 'thief', 0.3), f('duck', 'rusher', 0.25)], tip: 'Chạm vào đồ là dùng luôn.' },
  { name: 'Rừng nấm', map: 'bumper', items: true, foes: [f('panda', 'guard', 0.35), f('frog', 'rusher', 0.35)], tip: 'Đẩy đối thủ vào nấm cho bật ra ngoài.' },
  { name: 'Gấu Trúc khổng lồ', map: 'ice', items: true, boss: true, foes: [f('panda', 'charger', 0.4, { big: 14 })], tip: 'Né cho tới khi trùm xẹp lại, rồi hãy húc.' },
  { name: 'Cối xay gỗ', map: 'beam', items: true, foes: [f('cat', 'rusher', 0.45), f('fox', 'all', 0.45)], tip: 'Chạy cùng chiều với thanh gỗ.' },
  { name: 'Bánh vòng', map: 'ring', items: true, card: 'turbo', foes: [f('fox', 'charger', 0.5), f('alien', 'thief', 0.5)], tip: 'Coi chừng cái hố ở giữa.' },
  { name: 'Bập bênh', map: 'tilt', items: true, foes: [f('octopus', 'guard', 0.45), f('alien', 'rusher', 0.4), f('duck', 'rusher', 0.35)], tip: 'Đứng phía cao thì húc xuống mạnh hơn.' },
  { name: 'Dòng nước cuốn', map: 'swirl', items: true, card: 'slick', foes: [f('frog', 'all', 0.6), f('octopus', 'charger', 0.55)], tip: 'Đừng chống lại dòng nước, hãy đi theo nó.' },
  { name: 'Rồng canh cửa', map: 'snowball', items: true, boss: true, foes: [f('dragon', 'all', 0.55, { big: 18 })], tip: 'Để cầu tuyết lăn trúng Rồng.' },
  { name: 'Băng mỏng', map: 'ice', items: true, card: 'crack', foes: [f('alien', 'all', 0.5), f('fox', 'rusher', 0.45), f('frog', 'thief', 0.4)], tip: 'Đừng giẫm một chỗ nhiều lần.' },
  { name: 'Bão trên ba cánh hoa', map: 'clover', items: true, card: 'wind', foes: [f('unicorn', 'guard', 0.7), f('cat', 'charger', 0.65)], tip: 'Đứng ngược gió rồi hãy húc.' },
  { name: 'Hội đồng', map: 'bumper', items: true, foes: [f('fox', 'all', 0.25), f('duck', 'rusher', 0.2)], gang: true, tip: 'Hai đứa cùng phe. Cho chúng nó đứng gần nhau rồi thả pháo.' },
  { name: 'Đụng là văng', map: 'tilt', items: true, card: 'bouncy', foes: [f('dragon', 'rusher', 0.55), f('unicorn', 'all', 0.5), f('octopus', 'guard', 0.5)], tip: 'Một cú là đủ, cho cả hai bên.' },
  { name: 'Kỳ Lân vô địch', map: 'beam', items: true, boss: true, foes: [f('unicorn', 'all', 0.75, { big: 18 })], tip: 'Dụ trùm vào thanh gỗ, đợi nó xẹp rồi phản công.' },
  { name: 'Đại hội thú', map: 'swirl', items: true, card: 'giant', foes: [f('fox', 'all', 0.5), f('cat', 'rusher', 0.45), f('panda', 'guard', 0.45), f('frog', 'thief', 0.45), f('octopus', 'charger', 0.45)], tip: 'Để chúng húc nhau trước.' },
  { name: 'Lở tuyết trong đêm bão', map: 'snowball', items: false, card: 'wind', foes: [f('alien', 'charger', 0.8), f('unicorn', 'guard', 0.8)], tip: 'Không có đồ. Nhìn vệt đỏ.' },
  { name: 'Đỉnh tháp', map: 'ice', items: true, card: 'turbo', boss: true, foes: [f('dragon', 'all', 0.9, { big: 12 }), f('unicorn', 'all', 0.9, { big: 12 })], tip: 'Hai nhà vô địch cùng lúc. Chúc may mắn!' },
];

export const FLOOR_ROUNDS = 2;
export const FLOOR_LIVES = 3;
export const starsFor = (lost) => Math.max(0, FLOOR_LIVES - lost);
