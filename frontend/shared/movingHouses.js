// The six houses of "Chuyển Nhà Náo Loạn". One letter is one cell of 1 x 1.
//   #  wall            .  floor inside       ,  ground outside     +  doorway
//   W  window: smash it and it is a way through. In a `cloth` row a railing: only thrown things get over it
//   ~  flooded alley   T  the bed of the truck                     P  where somebody starts
//
// things: [id, name, x, y, weight, fragile, cells]. x and y: its top left cell. weight 2: heavy, two people carry it.
const ONE = [[0, 0]];
const TWO = [[0, 0], [1, 0]];
const THREE = [[0, 0], [1, 0], [2, 0]];
const SQUARE = [[0, 0], [1, 0], [0, 1], [1, 1]];
const CORNER = [[0, 0], [1, 0], [0, 1]];

const light = (id, name, x, y, fragile = false) => ({ id, name, x, y, heavy: false, fragile, cells: ONE });
const heavy = (id, name, x, y, cells, fragile = false) => ({ id, name, x, y, heavy: true, fragile, cells });

/**
 * hazards, all optional:
 *   runner  runs along `path` every `every` seconds after a warning; hit: 'drop' (let go of everything) or 'stun' (stand still)
 *   patrol  goes back and forth along `path` without a break
 *   dog     sleeps on the first point of `path` until somebody comes close, then does its round
 *   push    pushes everybody in `rect` now and then: the garden hose, the wave in the alley
 * doors: inner doors the wind blows shut, each a list of cells. puddle: [x, y, radius], slippery.
 * cloth: rows of railing with washing that swings to and fro: [y, from, to]. flow: where the water carries things.
 */
export const HOUSES = [
  {
    id: 'phong-tro',
    name: 'Phòng Trọ Sinh Viên',
    seconds: 120,
    ground: 'yard',
    tip: 'Đem đồ chạm vào xe là xong, đứng xa thì ném! Cửa kính cứ đập, thành đường tắt.',
    map: [
      '##########,,,,,,,,',
      '#........#,,,,,,,,',
      '#........#,TTTT,,,',
      '#........+,TTTT,,,',
      '#........+,TTTT,,,',
      '#..#.....W,,,,,,,,',
      '#..#.....W,,,,,,,,',
      '#........#,,,,,,,,',
      '##########,,,,,,,,',
      ',,P,P,P,P,,,,,,,,,',
    ],
    things: [
      light('noi-com', 'Nồi cơm điện', 1, 1, true),
      light('am-sieu-toc', 'Ấm siêu tốc', 3, 1, true),
      light('thung-mi', 'Thùng mì tôm', 5, 1),
      light('chong-sach', 'Chồng giáo trình', 8, 1),
      light('ba-lo', 'Ba lô laptop', 1, 3, true),
      light('quat-ban', 'Quạt bàn', 5, 4),
      light('xo-nhua', 'Xô nhựa', 1, 6),
      light('ghe-nhua', 'Chồng ghế nhựa', 4, 7),
      light('chan-goi', 'Bọc chăn gối', 7, 7),
      light('den-hoc', 'Đèn học', 8, 7, true),
    ],
    hazards: [{ kind: 'runner', look: 'cat', name: 'Mèo mướp', path: [[17.5, 6.6], [10.5, 6.6], [10.5, 0.7], [17.5, 0.7]], speed: 5.2, first: 16, every: 15, warn: 1.4, hit: 'drop' }],
  },
  {
    id: 'nha-cap-bon',
    name: 'Nhà Cấp Bốn Có Sân',
    seconds: 150,
    ground: 'yard',
    tip: 'Hai người khiêng đồ nặng, cùng giữ nút Quăng là nó bay lên xe!',
    map: [
      '############,,,,,,,,',
      '#.....#....#,,,,,,,,',
      '#.....#....#,,,,,,,,',
      '#.....+....#,TTTT,,,',
      '#.....+....+,TTTT,,,',
      '###++##....+,TTTT,,,',
      '#..........W,,,,,,,,',
      '#..........W,,,,,,,,',
      '#..........#,,,,,,,,',
      '#####++#####,,,,,,,,',
      ',,,,P,P,P,P,,,,,,,,,',
    ],
    things: [
      heavy('giuong', 'Giường gỗ', 1, 1, SQUARE),
      heavy('tu-lanh', 'Tủ lạnh', 7, 1, TWO),
      heavy('ban-an', 'Bàn ăn gỗ', 2, 7, TWO),
      light('tivi', 'Tivi', 10, 1, true),
      light('noi-com', 'Nồi cơm điện', 4, 1, true),
      light('quat-cay', 'Quạt cây', 1, 4),
      light('bep-ga', 'Bếp ga đôi', 8, 3),
      light('phich-nuoc', 'Phích nước', 1, 6, true),
      light('thung-gao', 'Thùng gạo', 6, 6),
      light('ghe-nhua', 'Chồng ghế nhựa', 9, 7),
      light('hoa-giay', 'Chậu hoa giấy', 12, 8, true),
    ],
    hazards: [
      { kind: 'runner', look: 'rooster', name: 'Gà trống', path: [[19.4, 1.4], [12.5, 1.4], [12.5, 7.6], [18.6, 7.6]], speed: 4.6, first: 20, every: 17, warn: 1.4, hit: 'drop' },
      { kind: 'push', look: 'hose', name: 'Vòi nước', rect: [12, 6, 16, 8], force: [3, 0], first: 9, every: 11, warn: 1.2, on: 1.6 },
    ],
  },
  {
    id: 'nha-ong',
    name: 'Nhà Ống Hẹp Và Dài',
    seconds: 180,
    ground: 'alley',
    tip: 'Đồ dài thì xoay dọc theo cửa. Gió khép cửa thì đẩy vào là mở.',
    map: [
      '################,,,,,,',
      '#....#.....#...#,,,,,,',
      '#....+.....+...#,,,,,,',
      '#....+.....+...#,TTTT,',
      '#....#.....#...+,TTTT,',
      '#....###++##...+,TTTT,',
      '#..............W,,,,,,',
      '#..............W,,,,,,',
      '####++######...#,,,,,,',
      '#..........+...#,,,,,,',
      '###########++###,,,,,,',
      ',,,,,P,P,P,P,,,,,,,,,,',
    ],
    things: [
      heavy('tu-quan-ao', 'Tủ quần áo', 1, 1, THREE),
      heavy('sofa-goc', 'Sofa góc', 7, 1, CORNER),
      heavy('may-giat', 'Máy giặt', 1, 9, TWO),
      heavy('ban-hoc', 'Bàn làm việc', 6, 9, TWO),
      light('quat-hop', 'Quạt hộp', 1, 5),
      light('guong', 'Gương soi', 10, 1, true),
      light('ke-giay', 'Kệ giày', 13, 1),
      light('binh-loc-nuoc', 'Bình lọc nước', 14, 2, true),
      light('thung-do', 'Thùng các-tông', 4, 9),
      light('lo-vi-song', 'Lò vi sóng', 9, 9, true),
      light('luoi-ho', 'Chậu lưỡi hổ', 13, 8, true),
    ],
    doors: [
      { cells: [[5, 2], [5, 3]], first: 18, every: 21 },
      { cells: [[11, 2], [11, 3]], first: 26, every: 23 },
    ],
    hazards: [{ kind: 'dog', look: 'dog', name: 'Chó cỏ', path: [[8.5, 7.1], [13.4, 7.1], [13.4, 2.4], [13.4, 7.1], [2.4, 7.1], [8.5, 7.1]], speed: 4.8, near: 1.25, warn: 0.6, rest: 9, hit: 'drop' }],
  },
  {
    id: 'quan-ca-phe',
    name: 'Quán Cà Phê Cóc',
    seconds: 170,
    ground: 'alley',
    tip: 'Nghe còi xe thì tránh ra! Cà phê đổ trước cửa trơn lắm.',
    map: [
      '############,,,,,,,,',
      '#....#.....#,,,,,,,,',
      '#....+.....#,,,,,,,,',
      '#....+.....+,TTTT,,,',
      '#....#.....+,TTTT,,,',
      '#..........W,TTTT,,,',
      '#..........W,,,,,,,,',
      '###++####++#,,,,,,,,',
      ',,,,,,,,,,,,,,,,,,,,',
      ',,,,P,P,P,P,,,,,,,,,',
      ',,,,,,,,,,,,,,,,,,,,',
    ],
    things: [
      heavy('tu-kinh', 'Tủ kính bánh ngọt', 6, 1, TWO, true),
      heavy('quay-pha-che', 'Quầy pha chế', 1, 1, THREE),
      heavy('tu-mat', 'Tủ mát nước ngọt', 1, 5, TWO, true),
      light('khay-ly', 'Khay ly thủy tinh', 9, 1, true),
      light('khay-phin', 'Khay phin cà phê', 10, 1, true),
      light('may-xay', 'Máy xay sinh tố', 1, 3, true),
      light('binh-tra-da', 'Bình trà đá', 7, 4, true),
      light('hu-duong', 'Hũ đường', 9, 5, true),
      light('loa-keo', 'Loa kéo', 5, 6),
      light('ghe-coc', 'Chồng ghế cóc', 1, 8),
      light('ban-xep', 'Bàn xếp inox', 7, 8),
      light('binh-hoa', 'Bình hoa', 11, 8, true),
    ],
    puddle: [11.85, 4.1, 0.85],
    hazards: [{ kind: 'runner', look: 'bike', name: 'Xe giao đá', path: [[12.5, 0.2], [12.5, 8.5], [0.2, 8.5]], speed: 7.5, first: 15, every: 17, warn: 2, hit: 'drop', hard: true }],
  },
  {
    id: 'nha-ngap',
    name: 'Nhà Mùa Nước Ngập',
    seconds: 185,
    ground: 'alley',
    tip: 'Lội nước thì chậm, đồ rơi xuống nước sẽ trôi. Ném qua cho lẹ!',
    map: [
      '###########,,,,,,,,,,',
      '#....#....#,,,,,,,,,,',
      '#....+....#,,,TTTT,,,',
      '#....+....+~~~TTTT,,,',
      '#....#....+~~~TTTT,,,',
      '#.........W~~~,,,,,,,',
      '#.........#~~~,,,,,,,',
      '####++#####~~~,,,,,,,',
      ',,,,~~~~~~~~~~,,,,,,,',
      ',,,,P,P,P,P,,,,,,,,,,',
      ',,,,,,,,,,,,,,,,,,,,,',
    ],
    things: [
      heavy('truong-ky', 'Ghế trường kỷ', 1, 1, THREE),
      heavy('tu-lanh', 'Tủ lạnh', 6, 1, TWO),
      heavy('may-giat', 'Máy giặt', 1, 5, TWO),
      light('tivi', 'Tivi', 9, 1, true),
      light('quat-cay', 'Quạt đứng', 1, 3),
      light('chong-sach', 'Chồng sách báo', 7, 3, true),
      light('bep-tu', 'Bếp từ', 8, 5, true),
      light('thau-nhua', 'Thau nhựa', 4, 6),
      light('binh-thuy', 'Bình thủy tinh', 6, 6, true),
      light('noi-ap-suat', 'Nồi áp suất', 9, 6),
      light('vali', 'Vali quần áo', 1, 8),
    ],
    flow: 0.35, // Down the alley beside the house, then along its front
    hazards: [{ kind: 'push', look: 'wave', name: 'Sóng', water: true, force: [2.6, 2.6], first: 14, every: 16, warn: 1.6, on: 1.3 }],
  },
  {
    id: 'chung-cu',
    name: 'Chung Cư Cũ Có Ban Công',
    seconds: 195,
    ground: 'alley',
    tip: 'Ném đồ qua ban công cho nhanh, nhớ canh lúc dây phơi đung đưa.',
    map: [
      '################,,,,,,',
      '#....#.....#...#,,,,,,',
      '#....+.....+...#,,,,,,',
      '#....+.....+...#,,,,,,',
      '#....#######...#,,,,,,',
      '#..............#,,,,,,',
      '#..............#,,,,,,',
      '###++##....+...+,TTTT,',
      '#.....#....+...+,TTTT,',
      '###WWWW#WWWW####,TTTT,',
      ',,,,,,,,,,,,,,,,,,,,,,',
      ',,,P,P,P,P,,,,,,,,,,,,',
    ],
    things: [
      heavy('giuong', 'Giường đôi', 1, 1, SQUARE),
      heavy('sofa-goc', 'Sofa góc', 6, 1, CORNER),
      heavy('tu-go', 'Tủ gỗ phòng khách', 7, 5, THREE),
      heavy('tu-lanh', 'Tủ lạnh', 13, 1, TWO),
      light('thung-quan-ao', 'Thùng quần áo', 1, 4),
      light('chan-goi', 'Bọc chăn gối', 9, 1),
      light('tivi', 'Tivi', 10, 3, true),
      light('am-chen', 'Bộ ấm chén', 14, 4, true),
      light('quat-cay', 'Quạt đứng', 1, 8),
      light('vali', 'Vali kéo', 3, 8),
      light('thung-do-choi', 'Thùng đồ chơi', 5, 8),
      light('ghe-xep', 'Chồng ghế xếp', 8, 8),
      light('chau-lan', 'Chậu lan', 10, 8, true),
    ],
    cloth: [[9, 3, 6], [9, 8, 11]],
    hazards: [{ kind: 'patrol', look: 'guard', name: 'Bác bảo vệ', path: [[16.5, 0.6], [16.5, 11.3]], speed: 1.5, hit: 'stun' }],
  },
];

export const HOUSE_COUNTS = [1, 3, 6];
