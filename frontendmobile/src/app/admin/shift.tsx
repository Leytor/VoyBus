import React from 'react';
import {ShiftFormScreen} from '../../features/martin-index';
import {RequireRole} from '../../features/martin-common/RequireRole';
export default function Route(){return <RequireRole role="admin" title="Editar turno"><ShiftFormScreen/></RequireRole>;}
