// Every block exists once. This entry has no server code; `@pagepress/blocks/server` renders trees

import { registerBlock } from './registry.js';
import { QueryLoop } from './blocks/QueryLoop.js';
import { NoResults } from './blocks/NoResults.js';
import { EntryContent } from './blocks/EntryContent.js';
import { SiteSearch } from './blocks/SiteSearch.js';
import { QueryFilter } from './blocks/QueryFilter.js';
import { Container } from './blocks/Container.js';
import { Section } from './blocks/Section.js';
import { Row } from './blocks/Row.js';
import { Column } from './blocks/Column.js';
import { Div } from './blocks/Div.js';
import { Text } from './blocks/Text.js';
import { Heading } from './blocks/Heading.js';
import { Button } from './blocks/Button.js';
import { Divider } from './blocks/Divider.js';
import { Spacer } from './blocks/Spacer.js';
import { Icon } from './blocks/Icon.js';
import { IconBox } from './blocks/IconBox.js';
import { Link } from './blocks/Link.js';
import { List } from './blocks/List.js';
import { Image } from './blocks/Image.js';
import { Video } from './blocks/Video.js';
import { HTMLBlock } from './blocks/HTMLBlock.js';
import { ConsentBanner } from './blocks/ConsentBanner.js';
import { NavMenu } from './blocks/NavMenu.js';
import { Breadcrumbs } from './blocks/Breadcrumbs.js';
import { Offcanvas } from './blocks/Offcanvas.js';
import { Form, FormStep, FormSubmit, FORM_FIELD_BLOCKS } from './blocks/forms.js';

// The order of the list of elements
for (const block of [
  Container, Section, Row, Column, Div,
  Text, Heading, Button, Divider, Spacer, Icon, IconBox, Link, List,
  Image, Video, HTMLBlock, ConsentBanner,
  QueryLoop, NoResults, EntryContent, QueryFilter, SiteSearch,
  NavMenu, Breadcrumbs, Offcanvas,
  Form, FormStep, ...FORM_FIELD_BLOCKS, FormSubmit,
]) registerBlock(block);

export * from './define.js';
export type { FilterData } from './blocks/QueryFilter.js';
export type { MenuData } from './blocks/NavMenu.js';
export type { BreadcrumbsData } from './blocks/Breadcrumbs.js';
export * from './registry.js';
export * from './css.js';
export * from './props.js';
export * from './safety.js';
export { textProp, escapeHtml } from './values.js';
