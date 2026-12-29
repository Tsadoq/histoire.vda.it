/** The words for AI and for a translation by a machine, in the three languages. */
export const aiWords = [
  // Capitals only: `ai` is an ordinary word in Italian and French. Nor is it a mention in a title in capitals, where more capitals follow.
  /\b(AI(?!\s+\p{Lu}{2})|IA)(?!\p{L})/u,
  // Not the initials of an author.
  /\b(A\.I\.|I\.A\.)(?!\s?\p{Lu}\p{Ll})/u,
  /artificial(ly)? intelligen|intelligenz[ae] artificial|intelligences? artificielle/i,
  /(machine|automatic(ally)?)[- ]translat|(traduzion|tradott|traduction|traduit)\p{L}* automati/iu,
  /language models?|modell[oi] linguistic|modèles? de langage/i,
  // No bare `Claude`, which is a French name.
  /ChatGPT|OpenAI|Anthropic|\bLLMs?\b/i,
];

export const mentionsAi = (text: string) => aiWords.some((words) => words.test(text));
