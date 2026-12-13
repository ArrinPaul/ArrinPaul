// Light theme: every card is drawn in GitHub's dark palette, and this maps each of those colours to its
// counterpart in GitHub's light palette. The README shows the right version with <picture>.

const DARK_TO_LIGHT = {
  '#0d1117': '#ffffff', // card background
  '#101826': '#f6f8fa', // background gradient end
  '#30363d': '#d0d7de', // border
  '#21262d': '#eaeef2', // grid lines and dividers
  '#161b22': '#ebedf0', // chip background and empty heatmap day
  '#c9d1d9': '#1f2328', // text
  '#e6edf3': '#1f2328', // strong text, and dark logos drawn light
  '#8b949e': '#59636e', // muted text
  '#58a6ff': '#0969da', // titles
  '#3fb950': '#1a7f37', // accent green
  '#0e4429': '#9be9a8', // heatmap level 1
  '#006d32': '#40c463', // heatmap level 2
  '#26a641': '#30a14e', // heatmap level 3
  '#39d353': '#216e39', // heatmap level 4
};
const PATTERN = new RegExp(Object.keys(DARK_TO_LIGHT).join('|'), 'g');

export const toLight = (svg) => svg.replace(PATTERN, (c) => DARK_TO_LIGHT[c]);

// "stats.svg" -> "stats-light.svg"
export const lightName = (file) => file.replace(/\.svg$/, '-light.svg');
