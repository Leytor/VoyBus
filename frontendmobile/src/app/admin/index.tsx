import React from 'react';
import {AdminMonitorScreen} from '../../features/martin-index';
import {RequireRole} from '../../features/martin-common/RequireRole';
import NotificationBell from '../../features/martin-common/NotificationBell';
export default function Route(){return <RequireRole role="admin" title="Monitoreo" headerRight={()=><NotificationBell inbox="admin"/>}><AdminMonitorScreen/></RequireRole>;}
