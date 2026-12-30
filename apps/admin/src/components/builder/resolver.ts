// PagePress v0.0.33 - 2026-12-30
// Component resolver for Craft.js

import { Container } from './components/Container';
import { Text } from './components/Text';
import { Heading } from './components/Heading';
import { BuilderImage } from './components/Image';
import { BuilderButton } from './components/Button';
import { HTMLBlock } from './components/HTMLBlock';
// Layout Components
import { Section } from './components/Section';
import { Row } from './components/Row';
import { Column } from './components/Column';
import { Div } from './components/Div';
// Basic Components
import { Divider } from './components/Divider';
import { Spacer } from './components/Spacer';
import { Icon } from './components/Icon';
import { IconBox } from './components/IconBox';
import { Link } from './components/Link';
import { List } from './components/List';
// Media Components
import { Video } from './components/Video';
import { MissingBlock } from './components/MissingBlock';
import { GlobalElement } from './components/GlobalElement';
import { withCanvasDynamics } from './dynamic/withCanvasDynamics';

/**
 * Component resolver map for Craft.js Editor
 * Maps component names to their implementations
 */
export const componentResolver = {
  // Core Components
  Container: withCanvasDynamics(Container),
  Text: withCanvasDynamics(Text),
  Heading: withCanvasDynamics(Heading),
  Image: withCanvasDynamics(BuilderImage),
  Button: withCanvasDynamics(BuilderButton),
  HTMLBlock: withCanvasDynamics(HTMLBlock),
  // Layout Components
  Section: withCanvasDynamics(Section),
  Row: withCanvasDynamics(Row),
  Column: withCanvasDynamics(Column),
  Div: withCanvasDynamics(Div),
  // Basic Components
  Divider: withCanvasDynamics(Divider),
  Spacer: withCanvasDynamics(Spacer),
  Icon: withCanvasDynamics(Icon),
  IconBox: withCanvasDynamics(IconBox),
  Link: withCanvasDynamics(Link),
  List: withCanvasDynamics(List),
  // Media Components
  Video: withCanvasDynamics(Video),
  // A reference to a global element
  GlobalElement: withCanvasDynamics(GlobalElement),
  // Stands in for blocks this builder does not have
  MissingBlock: withCanvasDynamics(MissingBlock),
};

/**
 * Type for component resolver
 */
export type ComponentResolver = typeof componentResolver;

/**
 * Component names
 */
export type ComponentName = keyof ComponentResolver;
