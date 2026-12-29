// Short things to say to a teammate with one tap, for each game that is played in teams.
import { GAME_TYPES } from '../constants';

const PHRASES = {
  [GAME_TYPES.HEAD_SOCCER]: ['Chuyền tui!', 'Về thủ đi!', 'Tui thủ, bạn lên!', 'Sút luôn!', 'Để tui!', 'Hay quá!'],
  [GAME_TYPES.ICE_CREAM]: ['Tách ra hai bên!', 'Chặn đường đó đi!', 'Qua giúp tui!', 'Tui hái phía này!', 'Coi chừng sau lưng!', 'Hay quá!'],
  [GAME_TYPES.RICOCHET_TANKS]: ['Đánh chung một đứa!', 'Coi chừng đạn nảy!', 'Tui nhặt đồ nha!', 'Lui lại đi!', 'Qua giúp tui!', 'Hay quá!'],
  [GAME_TYPES.PUPPET_ARCHERS]: ['Bắn đứa bên trên!', 'Bắn đứa bên dưới!', 'Coi chừng gió!', 'Nhắm vô đầu!', 'Né đi!', 'Hay quá!'],
  [GAME_TYPES.POOL]: ['Đánh nhẹ thôi!', 'Chặn bi cái lại!', 'Dọn bi dễ trước!', 'Để dành bi 8!', 'Bình tĩnh nha!', 'Hay quá!'],
  [GAME_TYPES.UNO]: ['Đổi màu đỏ!', 'Đổi màu vàng!', 'Đổi màu xanh lá!', 'Đổi màu xanh dương!', 'Tui sắp hết bài!', 'Chặn bên kia đi!'],
  [GAME_TYPES.LUDO]: ['Đá con đó đi!', 'Cho ngựa chạy trước!', 'Ra quân đi!', 'Đứng yên giữ chỗ!', 'Tui lo con này!', 'Hay quá!'],
  [GAME_TYPES.WALL_CHESS]: ['Chặn đứa bên trái!', 'Chặn đứa bên phải!', 'Giữ rào lại nha!', 'Bạn chạy đi, tui chặn!', 'Coi chừng bị vây!', 'Hay quá!'],
};

export const phrasesFor = (gameType) => PHRASES[gameType] || [];
