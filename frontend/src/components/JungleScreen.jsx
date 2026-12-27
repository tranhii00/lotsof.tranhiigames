import { useMemo } from 'react';
import { useRoom } from '../state/RoomContext';
import GameShell from './GameShell';
import JungleTable from './JungleTable';
import { useTableTalk } from './TableTalk';

const BOTH = [[0], [1]];
const NONE = [];

/** Cờ Thú in a room. */
export default function JungleScreen({ roomId, jungle, players: inRoom, playersList = [], mePlayer, oppPlayer, socketId: me, chatMsgs, onMove, onChat, onForfeit, onLeave }) {
  const { awayIds } = useRoom();
  const talk = useTableTalk(chatMsgs);
  const live = jungle.packets.at(-1);
  // Whoever leaves the room keeps the name on the board
  const people = live?.people;
  const players = useMemo(() => ({ ...people, ...inRoom }), [people, inRoom]);
  const side = live?.sides.indexOf(me) ?? -1;

  return (
    <GameShell
      title="Cờ Thú"
      roomId={roomId}
      playersList={playersList}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={me}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!live?.view.over}
      compactLandscape
    >
      <JungleTable jungle={jungle} me={me} hands={side < 0 ? NONE : BOTH[side]} players={players} talk={talk} awayIds={awayIds} timed onMove={onMove} onChat={onChat} />
    </GameShell>
  );
}
