import { Notice } from "@/components/play/notice";

// There is no lobby, no game list and nothing to create here: a game is opened from a launch URL (see /play and README.md).
export default function Home() {
  return (
    <Notice title="ChainCraft game client">
      <p>This page plays a game that was opened for you. Open the game again from ChainCraft.</p>
    </Notice>
  );
}
