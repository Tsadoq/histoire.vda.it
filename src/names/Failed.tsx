interface Props {
  text: string;
  /** On the button. */
  again: string;
  tryAgain: () => void;
}

/** Says in the card that something did not load, and offers to ask again. */
export default function Failed({ text, again, tryAgain }: Props) {
  return (
    <>
      <p class="card-message">{text}</p>
      <button
        class="card-again"
        onClick={({ currentTarget }) => {
          // The button goes away, and would take the focus with it.
          currentTarget.closest('section')!.focus();
          tryAgain();
        }}
      >
        {again}
      </button>
    </>
  );
}
