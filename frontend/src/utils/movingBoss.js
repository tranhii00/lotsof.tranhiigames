// Sếp Tám Thùng, who owns the removal company "Dọn Nhà Dô Ta" and comments on everything from a safe distance.
// Only jokes: whatever somebody needs to know stands in the other messages. Every page picks its own lines.

export const BOSS_NAME = 'Sếp Tám Thùng';

/** Said at the start of a house, by the id of the house. */
const BRIEFS = {
  'phong-tro': 'Phòng trọ có mười món thôi. Hồi trẻ tui dọn một mình, trong mơ.',
  'nha-cap-bon': 'Con gà trống nhà này cũng muốn đi theo. Đừng cho nó lên xe.',
  'nha-ong': 'Nhà ống bề ngang có chút xíu. Tủ kẹt thì hít bụng vô, tủ hít chứ không phải mình.',
  'quan-ca-phe': 'Chủ quán hứa mời cà phê. Tui uống rồi, ngon lắm nha.',
  'nha-ngap': 'Nước ngập tới mắt cá. Coi như công ty tặng một chuyến đi biển.',
  'chung-cu': 'Thang máy hư từ năm ngoái. May quá, nhà này có ban công.',
  'tap-hoa': 'Tạp hóa này còn ghi nợ tên tui. Dọn lẹ trước khi bà chủ nhớ ra.',
  'day-tro': 'Hai dãy trọ, một chiếc xe, không có thêm lương. Dô ta!',
  'biet-thu': 'Nhà của tui đó. Nhẹ tay giùm, nhất là bức tượng đẹp trai kia!',
};

const LINES = {
  glass: ['Cửa kính đó… thôi, trừ vô lương tháng sau.', 'Gọi là thông gió tự nhiên.', 'Tui không thấy gì hết. Tui đang nhìn chỗ khác.'],
  broken: ['Món đó cũ rồi. Ít nhất là từ bây giờ.', 'Lấy keo dán lại, khách không để ý đâu.', 'Tiếng gì vậy? Nghe giống tiếng tiền rơi.'],
  statue: ['TƯỢNG CỦA TUI! Có một cái cằm mà mài mất ba tháng!'],
  flat: ['Đồ đè người, không phải người khiêng đồ. Làm lại!', 'Còn thở không? Còn thì khiêng tiếp nha.'],
  slapped: ['Đồng nghiệp với nhau mà. Tát nhẹ thôi.', 'Phòng nhân sự có mình tui, mà tui bận rồi.'],
  hit: ['Hợp đồng không có tiền bảo hiểm thú nuôi đâu nha.', 'Né đi chứ! Tui ngồi đây còn né được.'],
  shoo: ['Tay nghề đuổi thú lên rồi đó.', 'Vậy mới là nhân viên của tháng!'],
  heave: ['Dịch vụ chuyển nhà đường hàng không!', 'Bay đẹp! Nhắm mắt cũng thấy đẹp, vì tui đang nhắm mắt.'],
  half: ['Được nửa đường rồi. Tui mệt giùm luôn đó.', 'Nửa xe rồi! Uống nước chút… thôi, dọn xong hẵng uống.'],
  hurry: ['Xe thuê theo giờ đó, lẹ lên!', 'Tui đếm tới hai mươi là xe chạy nha!'],
  perfect: ['Quá đỉnh! Tháng này tăng lương… cho tui.', 'Nhanh, gọn, không vỡ món nào. Mấy đứa có phải nhân viên của tui không vậy?'],
  messy: ['Xong rồi! Mảnh vỡ thì cứ nói là hàng lắp ráp.', 'Khách hỏi thì nói lúc dọn tới đã vậy rồi nha.'],
  slow: ['Xong là tốt rồi. Lần sau ra trước khi trời tối nha.', 'Chậm mà chắc. Mà chắc là hơi chậm.'],
  secret: ['Ủa, sao biết tui thích vậy? Nhiệm vụ mật mà!', 'Làm xong luôn nhiệm vụ mật. Ai mách vậy ta?'],
  lost: ['Hết giờ! Chủ mới dọn vô ngồi ghế mình rồi kìa.', 'Xe chạy mất rồi. Tại xe, không phải tại mình.'],
};

const used = new Map();

/** The next line of that kind; every line once before the first one comes again. */
export function bossLine(kind) {
  const lines = LINES[kind];
  if (!lines) return '';
  const at = used.get(kind) ?? Math.floor(Math.random() * lines.length);
  used.set(kind, at + 1);
  return lines[at % lines.length];
}

export const bossBrief = (houseId) => BRIEFS[houseId] || '';

/** What he says about a finished house. */
export function bossVerdict({ clear, stars = 0, broken = 0, goals = null }) {
  if (!clear) return bossLine('lost');
  if (goals?.length && goals.every(Boolean)) return bossLine('secret');
  if (stars === 3) return bossLine('perfect');
  return bossLine(broken ? 'messy' : 'slow');
}

const QUIET_MS = 11_000; // From one remark to the next: he must not talk over the match

/** Decides when he opens his mouth during a house. */
export function createBoss() {
  let nextAt = 0;
  return {
    reset() {
      nextAt = 0;
    },
    /** A line, or '' when he has just said something. */
    remark(kind, now) {
      if (now < nextAt && kind !== 'statue') return '';
      nextAt = now + QUIET_MS;
      return bossLine(kind);
    },
  };
}
