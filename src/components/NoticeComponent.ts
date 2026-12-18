import AppStore from "../store/AppStore";
import {$t} from "../helpers/LangHelper";

interface SkippedFile {
    name: string,
    message: string,
}

/**
 * Notice about files of dropped folders that were skipped (event "filesSkipped")
 */
class NoticeComponent {
    private el: HTMLElement;

    constructor(store: AppStore) {
        this.el = document.createElement('div');
        this.el.classList.add('huply-notice', 'is-hidden');
        this.el.setAttribute('role', 'status');

        store.events.subscribe('filesSkipped', (files: SkippedFile[]) => this.show(files));
    }

    render(): HTMLElement {
        return this.el;
    }

    show(files: SkippedFile[]) {
        const text = document.createElement('p');
        text.classList.add('huply-notice-text');
        text.textContent = $t('filesSkipped', {count: files.length});

        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.textContent = $t('showDetails');
        details.appendChild(summary);
        const list = document.createElement('ul');
        files.forEach((file) => {
            const item = document.createElement('li');
            // textContent: file names may contain HTML
            item.textContent = `${file.name}: ${file.message}`;
            list.appendChild(item);
        });
        details.appendChild(list);

        const close = document.createElement('button');
        close.type = 'button';
        close.classList.add('huply-notice-close');
        close.setAttribute('aria-label', $t('close'));
        close.textContent = '×';
        close.addEventListener('click', () => this.el.classList.add('is-hidden'));

        this.el.replaceChildren(close, text, details);
        this.el.classList.remove('is-hidden');
    }
}

export default NoticeComponent;
