import { useEffect, useMemo } from 'react';
import { useRoom } from '../state/RoomContext';
import { bgm } from '../utils/bgm';
import { wallMusic } from '../utils/wallAudio';
import GameShell from './GameShell';
import { QuickEmotes, useTableTalk } from './TableTalk';
import WallTable from './WallTable';

/** Cờ Chặn Tường with the others in the room. */
export default function WallScreen({
  roomId, walls, players: inRoom, playersList = [], mePlayer, oppPlayer, socketId: me, chatMsgs, reviewing, onAction, onChat, onForfeit, onLeave,
}) {
  const { awayIds } = useRoom();
  const talk = useTableTalk(chatMsgs);
  useEffect(() => {
    bgm.visit(wallMusic);
    return () => bgm.visit(null);
  }, []);

  // Pawns keep their colour and name after their player has left the room
  const last = walls.packets.at(-1);
  const people = last?.people;
  const players = useMemo(() => ({ ...people, ...inRoom }), [people, inRoom]);
  const hands = useMemo(() => [me], [me]);

  return (
    <GameShell
      title="Cờ Chặn Tường"
      roomId={roomId}
      playersList={playersList}
      mePlayer={mePlayer}
      oppPlayer={oppPlayer}
      socketId={me}
      chatMsgs={chatMsgs}
      onChat={onChat}
      onForfeit={onForfeit}
      onLeave={onLeave}
      canForfeit={!last?.view.quit[me] && last?.view.phase !== 'over'}
      compactLandscape
    >
      <WallTable
        walls={walls}
        me={me}
        hands={hands}
        players={players}
        awayIds={awayIds}
        talk={talk}
        emotes={me && <QuickEmotes onSend={onChat} />}
        reviewing={reviewing}
        onAction={onAction}
      />
    </GameShell>
  );
}
