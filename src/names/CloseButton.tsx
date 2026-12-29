import Icon, { cross } from './Icon';
import './CloseButton.css';

/** The cross that closes a panel or a card. */
export default function CloseButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button class="close" aria-label={label} onClick={onClick}>
      <Icon path={cross} />
    </button>
  );
}
