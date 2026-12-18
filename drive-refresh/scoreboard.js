// Only the public image IDs cross from the extension to the scoreboard.
const root = document.documentElement;
root.dataset.driveSlides = 'loading';
chrome.runtime.sendMessage('readFolder').catch(() => []).then(ids => {
  root.dataset.driveSlides = JSON.stringify(ids || []);
  document.dispatchEvent(new Event('drive-slides-ready'));
});
