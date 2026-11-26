// The menus drawn in HTML over the game: the title card with its mission list, the pause card
// and the debrief with its stars. The game tells it what to show; clicks call back into the game.

export class Ui {
  constructor(root) {
    this.title = root.querySelector('#title');
    this.list = root.querySelector('#missions');
    this.pauseCard = root.querySelector('#pause');
    this.debriefCard = root.querySelector('#debrief');
    this.onStart = () => {};
    this.onRetry = () => {};
    this.onMenu = () => {};
    this.onResume = () => {};
    this.onRestart = () => {};
    root.querySelector('#retry').addEventListener('click', () => this.onRetry());
    root.querySelector('#menu').addEventListener('click', () => this.onMenu());
    root.querySelector('#resume').addEventListener('click', () => this.onResume());
    root.querySelector('#restart').addEventListener('click', () => this.onRestart());
    root.querySelector('#hangar').addEventListener('click', () => this.onMenu());
  }

  hideAll() {
    for (const card of [this.title, this.pauseCard, this.debriefCard]) card.hidden = true;
  }

  showTitle(missions, selected) {
    this.hideAll();
    this.list.replaceChildren();
    missions.forEach((mission, index) => {
      const button = document.createElement('button');
      button.className = 'mission';
      button.innerHTML = `<span class="key">${index + 1}</span><span class="name"></span><span class="brief"></span>`;
      button.querySelector('.name').textContent = mission.title;
      button.querySelector('.brief').textContent = mission.brief;
      button.addEventListener('click', () => this.onStart(index));
      this.list.append(button);
    });
    this.highlight(selected);
    this.title.hidden = false;
  }

  highlight(selected) {
    [...this.list.children].forEach((button, index) => button.classList.toggle('selected', index === selected));
  }

  showPause() {
    this.hideAll();
    this.pauseCard.hidden = false;
  }

  showDebrief({ title, mission, lines, stars }) {
    this.hideAll();
    this.debriefCard.querySelector('h2').textContent = title;
    this.debriefCard.querySelector('.mission-name').textContent = mission;
    this.debriefCard.querySelector('.stars').textContent = '\u2605'.repeat(stars) + '\u2606'.repeat(3 - stars);
    const list = this.debriefCard.querySelector('ul');
    list.replaceChildren(...lines.map((line) => Object.assign(document.createElement('li'), { textContent: line })));
    this.debriefCard.hidden = false;
  }
}
