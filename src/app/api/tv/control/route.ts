import { NextRequest, NextResponse } from 'next/server';
import {
  getTvConfigs,
  saveTvConfigs,
  triggerTvAction,
  StationTvConfig
} from '@/lib/tvController';
import { requireStaff } from '@/lib/apiAuth';
import prisma from '@/lib/prisma';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    if (!(await requireStaff(req))) {
      return NextResponse.json({ success: false, error: 'Unauthorized staff access.' }, { status: 401 });
    }
    const configs = getTvConfigs();
    const sanitized = configs.map(({ psk: _psk, ...config }) => ({
      ...config,
      hasPsk: Boolean(_psk),
    }));
    return NextResponse.json({ success: true, configs: sanitized });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: errorMsg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!(await requireStaff(req))) {
      return NextResponse.json({ success: false, error: 'Unauthorized staff access.' }, { status: 401 });
    }
    const body = await req.json();

    // If updating configuration
    if ((body.updateConfigs || body.action === 'save_configs') && Array.isArray(body.configs)) {
      const configs = body.configs as StationTvConfig[];
      const stationIds = [...new Set(configs.map((config) => config.stationId))];
      const consoles = await prisma.console.findMany({
        where: { id: { in: stationIds } },
        select: { id: true },
      });
      const existingIds = new Set(consoles.map((console) => console.id));
      if (stationIds.some((stationId) => !existingIds.has(stationId))) {
        return NextResponse.json({ success: false, message: 'Unknown stationId in TV configuration.' }, { status: 400 });
      }
      const saved = saveTvConfigs(configs);
      const sanitized = getTvConfigs().map(({ psk: _psk, ...config }) => ({ ...config, hasPsk: Boolean(_psk) }));
      return NextResponse.json({ success: saved, message: 'TV configurations saved successfully.', configs: sanitized });
    }

    // If updating a single station's TV configuration
    if (body.action === 'save_station_tv' && body.stationId) {
      const console = await prisma.console.findUnique({ where: { id: String(body.stationId) }, select: { id: true } });
      if (!console) {
        return NextResponse.json({ success: false, message: 'Unknown stationId.' }, { status: 400 });
      }
      const current = getTvConfigs();
      let matched = false;
      const updated = current.map((tv) => {
        if (tv.stationId.toLowerCase() === body.stationId.toLowerCase()) {
          matched = true;
          return {
            ...tv,
            ip: body.ip !== undefined ? String(body.ip).trim() : tv.ip,
            mac: body.mac !== undefined ? String(body.mac).trim() : tv.mac,
            tvBrand: body.tvBrand || tv.tvBrand,
            hdmiInput: body.hdmiInput || tv.hdmiInput,
            psk: body.psk !== undefined ? String(body.psk) : tv.psk,
            enabled: body.enabled !== undefined ? Boolean(body.enabled) : tv.enabled,
          };
        }
        return tv;
      });

      if (!matched) {
        // Station not in current list, add it
        updated.push({
          stationId: body.stationId,
          stationName: body.stationName || `Station ${body.stationId}`,
          tvBrand: body.tvBrand || 'LG',
          ip: body.ip ? String(body.ip).trim() : '',
          mac: body.mac ? String(body.mac).trim() : '',
          hdmiInput: body.hdmiInput || 'HDMI_1',
          psk: body.psk ? String(body.psk) : '',
          enabled: true,
        });
      }

      const saved = saveTvConfigs(updated);
      const sanitized = getTvConfigs().map(({ psk: _psk, ...config }) => ({ ...config, hasPsk: Boolean(_psk) }));
      return NextResponse.json({
        success: saved,
        message: `Network settings saved for Station "${body.stationId}".`,
        configs: sanitized
      });
    }

    const { stationId, action, message, hdmiPort } = body;

    if (!stationId || !action) {
      return NextResponse.json(
        { success: false, message: 'Missing stationId or action parameter.' },
        { status: 400 }
      );
    }

    const result = await triggerTvAction(stationId, action, { message, hdmiPort });
    return NextResponse.json(result);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      { success: false, message: `Server error: ${errorMsg}` },
      { status: 500 }
    );
  }
}

