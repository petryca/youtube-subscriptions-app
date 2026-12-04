// Public configuration. The Google OAuth client ID is public by design for browser apps.
// Never put tokens or secrets here: the GitHub token is entered in Settings and kept in localStorage.

export const config = {
  // Google Cloud > Credentials > OAuth client ID (Web application). Filled in at phase 4.
  googleClientId: "",

  // Default data repo; can be changed in Settings.
  dataRepo: {
    owner: "petryca",
    repo: "ytsubs-data",
    path: "subscriptions.json",
    branch: "master",
  },

  // Local development only: the gitignored clone of the data repo, served by
  // `python3 -m http.server 8765`. Not present on GitHub Pages.
  devSample: "ytsubs-data/subscriptions.json",
};
