import type { RouteObject } from 'react-router';
import { GalleryPage } from './components/GalleryPage';

export const routes: RouteObject[] = [{ path: '_ds', element: <GalleryPage /> }];
