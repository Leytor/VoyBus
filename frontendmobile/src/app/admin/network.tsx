import React from 'react';
import {NetworkScreen} from '../../features/martin-index';
import {RequireRole} from '../../features/martin-common/RequireRole';
export default function Route(){return <RequireRole role="admin" title="Red de transporte"><NetworkScreen/></RequireRole>;}
