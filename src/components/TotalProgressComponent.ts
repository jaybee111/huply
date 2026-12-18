import AppStore from "../store/AppStore";
import {$t} from "../helpers/LangHelper";
import {formatDuration, formatSpeed} from "../helpers/TransferHelper";

/**
 * Progress of all files of the current upload batch (option "showTotalProgress").
 * Visible while at least two files of a batch are uploading or waiting.
 */
class TotalProgressComponent {
    private store: AppStore;
    private el: HTMLElement;
    private textEl: HTMLElement;
    private barEl: HTMLElement;
    private barValueEl: HTMLElement;

    constructor(store: AppStore) {
        this.store = store;

        this.el = document.createElement('div');
        this.el.classList.add('huply-total-progress', 'is-hidden');

        this.textEl = document.createElement('p');
        this.textEl.classList.add('huply-total-progress-text');
        this.textEl.setAttribute('aria-live', 'polite');

        this.barEl = document.createElement('div');
        this.barEl.classList.add('huply-total-progress-bar');
        this.barEl.setAttribute('role', 'progressbar');
        this.barEl.setAttribute('aria-valuemin', '0');
        this.barEl.setAttribute('aria-valuemax', '100');

        this.barValueEl = document.createElement('div');
        this.barValueEl.classList.add('huply-total-progress-bar-value');
        this.barEl.appendChild(this.barValueEl);

        this.el.appendChild(this.textEl);
        this.el.appendChild(this.barEl);

        store.events.subscribe('totalProgress', () => this.update());
    }

    render(): HTMLElement {
        return this.el;
    }

    update() {
        const progress = this.store.getTotalProgress();
        const visible = progress.filesTotal >= 2 && !progress.complete;
        this.el.classList.toggle('is-hidden', !visible);
        if(!visible) {
            return;
        }

        const percent = Math.floor(progress.percent);
        const parts = [
            $t('totalProgress', {done: progress.filesDone, total: progress.filesTotal}),
            `${percent}%`,
        ];
        if(this.store.options.showTransferStats !== false && progress.speed) {
            parts.push(formatSpeed(progress.speed, this.store.options.lang));
            if(progress.eta !== undefined) {
                parts.push($t('timeRemaining', {time: formatDuration(progress.eta)}));
            }
        }

        this.textEl.textContent = parts.join(' · ');
        this.barValueEl.style.width = `${progress.percent}%`;
        this.barEl.setAttribute('aria-valuenow', String(percent));
    }
}

export default TotalProgressComponent;
