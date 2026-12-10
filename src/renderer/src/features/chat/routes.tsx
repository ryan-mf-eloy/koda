import type { RouteObject } from 'react-router';
import { ChatPage } from './components/ChatPage';

export const routes: RouteObject[] = [{ path: 'chat/:conversationId', element: <ChatPage /> }];
