import { useMemo } from 'react';
import { GAME_META, GAME_TYPES, SOLO_GAMES } from '../constants';
import { ITEM_IDS, LEVELS as ALLEYS } from '../../shared/alleyRules.js';
import { LEVELS } from '../../shared/iceLevels.js';
import { HOUSES } from '../../shared/movingHouses.js';
import { POOL_MODE_INFO } from '../../shared/poolRules.js';
import { FLOORS } from '../../shared/sumoTower.js';
import { useAccount } from '../utils/account';
import { FOES as ANIMALS, LESSONS, loadScore } from '../utils/jungleSolo';
import { loadArcher } from '../utils/archerStore';
import { loadMoving } from '../utils/movingStore';
import { loadSumo } from '../utils/sumoStore';
import { loadBest } from '../utils/store2048';
import { TRACKS, loadLantern } from '../utils/tunnelStore';
import { FOES, loadWalls } from '../utils/wallStore';
import styles from './RoomScreen.module.css';

// Drawn by scripts/make-covers.mjs, one picture per game
const COVERS = import.meta.glob('../assets/covers/*.webp', { eager: true, import: 'default' });
const coverOf = (name) => COVERS[`../assets/covers/${name}.webp`];

export function summarizeSettings(gameType, s) {
  if (!s) return '';
  switch (gameType) {
    case GAME_TYPES.CARO:
      return '30s/lượt • Chặn 2 đầu';
    case GAME_TYPES.OTHELLO:
      return `Bàn ${s.boardSize === 6 ? '6×6' : '8×8'} • 30s/lượt`;
    case GAME_TYPES.SENTENCE_SCRAMBLE:
      return `Đích ${s.targetScore} câu`;
    case GAME_TYPES.WORD_CHAIN:
      return '10s/lượt • 3 HP';
    case GAME_TYPES.ENGLISH_WORD_BUILDER:
      return `Đích ${s.targetScore} điểm`;
    case GAME_TYPES.RICOCHET_TANKS:
      return `Đích ${s.targetScore}đ${s.teamMode === '2v2' ? ' • Đội 2v2' : ' • 1 HP • Item'}`;
    case GAME_TYPES.SUMO_ARENA:
      return `${s.play === 'classic' ? 'Cổ điển' : s.mode === 'crown' ? 'Giữ vương miện' : 'Trụ cuối'} • ${s.teamMode === 'teams' ? `${s.teamCount} đội` : s.play === 'classic' ? 'Sàn rụng dần' : '8 đài, 6 vật phẩm'}`;
    case GAME_TYPES.BOMB_ARENA:
      return `Đích ${s.targetScore}đ • 5 loại đồ`;
    case GAME_TYPES.ICE_CREAM:
      if (s.mode === 'hunt') return `Hái & Bắt • ${s.turns} lượt`;
      return s.mode === 'ffa' ? 'Tranh trái cây • 3 sân' : `Vượt ải cùng nhau • ${s.levels} ải`;
    case GAME_TYPES.HEAD_SOCCER:
      return `${s.targetScore} bàn • ${s.matchS} giây`;
    case GAME_TYPES.LANTERN_RUN:
      return `${s.mode === 'last' ? `${s.targetScore} vòng • Ai trụ lâu nhất` : `${s.targetScore} đường đua`}${s.teamMode === 'teams' ? ` • ${s.teamCount} đội` : s.items && s.mode !== 'last' ? ' • 5 loại đồ' : ''}`;
    case GAME_TYPES.TRAP_ALLEY:
      return `Đích ${s.targetScore} xu • ${ITEM_IDS.length - 1} món đồ`;
    case GAME_TYPES.MOVING_HOUSE:
      return `${Math.min(s.houses, HOUSES.length - s.start)} căn nhà • Từ căn ${s.start + 1}`;
    case GAME_TYPES.PUPPET_ARCHERS:
      return s.teamMode === 'coop' ? 'Cả nhóm vượt đợt' : `Đích ${s.targetScore} round${s.teamMode === '2v2' ? ' • Đội 2v2' : ''}`;
    case GAME_TYPES.POOL:
      return `${POOL_MODE_INFO[s.mode].name} • ${s.turnMs / 1000}s/cú`;
    case GAME_TYPES.JUNGLE:
      return `Bàn 7×9 • ${s.turnMs / 1000}s/lượt`;
    case GAME_TYPES.LUDO:
      return `${s.quick === false ? 'Truyền thống, 4 ngựa' : 'Ván nhanh, 2 ngựa'} • ${s.teamMode === '2v2' ? 'Đội 2v2' : s.mode === 'skill' ? 'Có phép' : 'Không phép'}`;
    case GAME_TYPES.WALL_CHESS:
      return `${s.mode === 'crown' ? 'Giành vương miện' : 'Chạy sang bờ'} • ${s.teamMode === '2v2' ? 'Đội 2v2' : `Bàn ${s.size}×${s.size}`}${s.hammer ? ' • Có búa' : ''}`;
    case GAME_TYPES.UNO:
      return `${s.mode === 'nomercy' ? 'No Mercy' : 'Cổ điển'} • ${s.teamMode === 'teams' ? `${s.teamCount} đội` : s.target ? `Đích ${s.target}đ` : '1 ván'}`;
    default:
      return '';
  }
}

const sum = (list) => list.reduce((a, b) => a + b, 0);

/** What each single-player game offers, and how far I got in it on this device. */
function soloInfo() {
  const lantern = sum(loadLantern().stars);
  const archer = loadArcher().stars;
  const best = loadBest();
  const walls = sum(loadWalls().stars);
  const jungle = sum(loadScore().stars);
  const moving = sum(loadMoving().stars);
  const sumo = sum(loadSumo().stars);
  return {
    sumo: { cover: GAME_TYPES.SUMO_ARENA, accent: 'cyan', text: 'Leo tháp đấu các võ sĩ máy, hoặc đấu nhanh trên 8 đài.', chip: sumo ? `${sumo}/${FLOORS.length * 3} sao` : `${FLOORS.length} tầng tháp` },
    moving: { cover: GAME_TYPES.MOVING_HOUSE, accent: 'amber', text: 'Khiêng đồ, ném đồ lên xe ba gác trước khi hết giờ.', chip: moving ? `${moving}/${HOUSES.length * 3} sao` : `${HOUSES.length} căn nhà` },
    alley: { cover: GAME_TYPES.TRAP_ALLEY, accent: 'amber', text: 'Đặt bẫy vào hẻm rồi đua với máy, hoặc 2 người chung bàn phím.', chip: `${ALLEYS.length} màn, ${ITEM_IDS.length - 1} món đồ` },
    walls: { cover: GAME_TYPES.WALL_CHESS, accent: 'emerald', text: 'Đấu trí với 8 con thú, cắm rào bẻ đường, giải thế mê cung.', chip: walls ? `${walls}/${FOES.length * 3} sao` : `${FOES.length} đối thủ, từ dễ tới rất khó` },
    jungle: { cover: GAME_TYPES.JUNGLE, accent: 'emerald', text: 'Voi, Sư Tử, Hổ... và Chuột ăn được Voi. Vượt sông, vào hang là thắng.', chip: jungle ? `${jungle}/${ANIMALS.length * 3} sao` : `${ANIMALS.length} đối thủ và ${LESSONS.length} bài học` },
    lantern: { cover: GAME_TYPES.LANTERN_RUN, accent: 'amber', text: 'Đua với máy hoặc chạy vô tận trong lồng đèn khổng lồ.', chip: lantern ? `${lantern}/${TRACKS.length * 3} sao` : `${TRACKS.length} đường đua` },
    archers: { cover: GAME_TYPES.PUPPET_ARCHERS, accent: 'amber', text: 'Kéo cung, thả tên, hạ rối máy qua từng ải.', chip: sum(archer) ? `${sum(archer)}/${archer.length * 3} sao` : `${archer.length} ải và vô tận` },
    kem: { cover: GAME_TYPES.ICE_CREAM, accent: 'cyan', text: 'Hái trái cây, dựng băng chặn quái.', chip: `${LEVELS.length} ải, hoặc đấu với máy` },
    2048: { cover: 'solo_2048', accent: 'amber', text: 'Dồn các ô cùng số cho tới 2048.', chip: best ? `Kỷ lục ${best.toLocaleString('vi-VN')}` : 'Chơi lúc nào cũng được' },
  };
}

/** told: said on the picture after somebody touched a game they may not choose. wishedBy: who asked for this game. */
export function GameCard({ cover, accent, title, text, chip, people, locked, readOnly, told, wishedBy, pressed, onClick }) {
  return (
    <button
      type="button"
      disabled={Boolean(locked)}
      aria-disabled={readOnly || undefined}
      aria-pressed={pressed}
      className={`${styles.gameCard} ${styles[`accent_${accent}`]} ${locked ? styles.gameCardLocked : ''} ${readOnly ? styles.readOnly : ''} ${wishedBy ? styles.wished : ''}`}
      onClick={onClick}
    >
      <span className={styles.coverWrap}>
        <img className={styles.cover} src={coverOf(cover)} alt="" width="640" height="360" loading="lazy" decoding="async" onError={(e) => (e.currentTarget.style.visibility = 'hidden')} />
        <span className={`${styles.people} ${told ? styles.told : ''}`} role={told ? 'status' : undefined}>
          {locked || told || people}
        </span>
        {wishedBy && <span className={styles.wish}>{wishedBy}</span>}
      </span>
      <span className={styles.cardBody}>
        <span className={styles.gameTitle}>{title}</span>
        <span className={styles.gameDesc}>{text}</span>
        <span className={styles.settingChip}>{chip}</span>
      </span>
    </button>
  );
}

/** Every single-player game. In the lobby as well as in a room where nobody else is yet. */
export function SoloSection({ text, problem, onPlay }) {
  const { rev } = useAccount(); // Goes up when the account brought progress from another device
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const progress = useMemo(soloInfo, [rev]);
  return (
    <section className={styles.section} aria-labelledby="solo-heading">
      <div className={styles.sectionHead}>
        <h2 id="solo-heading">Chơi ngay một mình</h2>
        <p>{text}</p>
      </div>
      {problem && (
        <p className={styles.notice} role="alert">
          {problem}
        </p>
      )}
      <div className={`${styles.grid} ${styles.soloGrid}`}>
        {SOLO_GAMES.map((s) => (
          <GameCard key={s.id} {...progress[s.id]} title={s.title} people={s.gameType ? `1–${GAME_META[s.gameType].maxPlayers} người` : '1 người'} onClick={() => onPlay(s.id)} />
        ))}
      </div>
    </section>
  );
}
