import { config, icon } from '@fortawesome/fontawesome-svg-core';
import { faGripDotsVertical } from '@fortawesome/sharp-solid-svg-icons';
import {
  faAlignCenter, faAlignLeft, faAlignRight, faGear, faAnglesLeft, faAnglesRight, faChevronLeft, faChevronRight,
  faArrowDown, faArrowDownToLine, faArrowLeft, faArrowRight, faArrowUp, faArrowUpFromBracket, faArrowsRotate, faCalendarDays, faCheck, faClock, faClone, faChevronDown, faDesktop, faEye, faLayerGroup, faLink, faMagnifyingGlass, faMinus,
  faImages, faListOl, faListUl, faMobileScreenButton, faPalette, faPencil, faPlus, faRotateLeft, faRotateRight, faTabletScreenButton, faTrashCan, faXmark,
} from '@fortawesome/pro-regular-svg-icons';
import '@fortawesome/fontawesome-svg-core/styles.css';

config.autoAddCss = false;

const icons = {
  chevron: faChevronDown,
  chevronLeft: faChevronLeft,
  chevronRight: faChevronRight,
  anglesLeft: faAnglesLeft,
  anglesRight: faAnglesRight,
  duplicate: faClone,
  preview: faEye,
  desktop: faDesktop,
  tablet: faTabletScreenButton,
  mobile: faMobileScreenButton,
  edit: faPencil,
  up: faArrowUp,
  down: faArrowDown,
  left: faArrowLeft,
  right: faArrowRight,
  drop: faArrowDownToLine,
  swap: faArrowsRotate,
  undo: faRotateLeft,
  redo: faRotateRight,
  close: faXmark,
  module: faLayerGroup,
  link: faLink,
  add: faPlus,
  minus: faMinus,
  remove: faTrashCan,
  bulletList: faListUl,
  numberedList: faListOl,
  alignLeft: faAlignLeft,
  alignCenter: faAlignCenter,
  alignRight: faAlignRight,
  settings: faGear,
  palette: faPalette,
  columnGrip: faGripDotsVertical,
  search: faMagnifyingGlass,
  upload: faArrowUpFromBracket,
  gallery: faImages,
  check: faCheck,
  calendar: faCalendarDays,
  clock: faClock,
};

export function createIcon(name) {
  const [svg] = icon(icons[name]).node;
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('editor-icon');
  return svg;
}
