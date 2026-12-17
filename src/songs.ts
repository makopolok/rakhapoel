// Song of the day: the Hapoel supporter songs the bot posts, one each morning (Israel time).
//
// Each song is posted exactly as written here: the lyrics go out in full, with their line breaks,
// and nothing is added to them. The bot picks a song it hasn't posted yet, until every song on
// the list has had its day; then it starts a new round.
//
// To add a song, copy the block below, give it an id nobody else uses (it is how the bot remembers
// which songs it already posted, so don't change an id once the song is live), and paste the words
// between the backticks. melody and youtube are optional: leave them out if you don't have them.
//
//   {
//     id: "short-english-id",
//     title: "שם השיר",
//     melody: "על הלחן של ...",
//     lyrics: `
//   שורה ראשונה
//   שורה שנייה
//   `,
//     youtube: "https://www.youtube.com/watch?v=...",
//   },

export interface Song {
  id: string;
  title: string;
  // The tune it is sung to, as you'd like it shown (optional)
  melody?: string;
  // The full words, line by line
  lyrics: string;
  // A YouTube video of this song from the stands (optional)
  youtube?: string;
}

export const SONGS: Song[] = [
  // Songs go here.
];
