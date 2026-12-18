import AppStore from "../store/AppStore";
import FileService from "../services/FileService";

class FileInputComponent {
    private el: HTMLInputElement;

    constructor(el: Element, store: AppStore) {
        this.el = el.cloneNode(true) as HTMLInputElement;

        // Add default class to input
        this.el.setAttribute('name', `${el.getAttribute('name')}_real`);

        // Add default class to input
        this.el.classList.add('huply-input');

        // Add accept - Attribute
        if(store.options?.allowedFileTypes) {
            this.el.setAttribute('accept', store.options?.allowedFileTypes.join(','));
        }

        // File added
        this.el.addEventListener('change', (e) => {
            e.preventDefault();
            const input = e.target as HTMLInputElement | null;
            if(!input?.files) {
                return;
            }

            new FileService(store).addFiles(Array.from(input.files));

            // Reset, so the same file can be selected again (e.g. after deleting it).
            // The files are uploaded by huply; they must not be submitted with the form a second time.
            input.value = '';
        });
    }

    render(): HTMLInputElement {
        return this.el;
    }
}


export default FileInputComponent;
