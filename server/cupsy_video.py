"""Cupsy video model IDs and limits from /v1/models, checked 2026-12-19."""
import math

SEEDANCE_25 = 'seedance-2.5'
SEEDANCE_25_MODERATED = 'seedance-2.5-moderated'
SEEDANCE_26 = 'seedance-2.6'
MODELS = (SEEDANCE_25, SEEDANCE_25_MODERATED, SEEDANCE_26)
PROFILE_MODELS = frozenset((*MODELS, 'dreamina-seedance-2.5'))
RESOLUTIONS = {
    SEEDANCE_25: ('480p', '720p', '1080p', '4k'),
    SEEDANCE_25_MODERATED: ('480p', '720p', '1080p', '4k'),
    SEEDANCE_26: ('720p', '1080p', '4k'),
}
OUTPUT_FORMATS = ('mp4', 'mov')
RATIOS = ('adaptive', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9')
TASK_TYPES = ('auto', 'reference', 'edit', 'extend')
MAX_SECONDS = 30
MAX_INPUTS = {'reference_image': 30, 'reference_video': 10, 'reference_audio': 10}


def normalize_model(value):
    model = str(value or '').strip().lower()
    return SEEDANCE_25 if model == 'dreamina-seedance-2.5' else model


def capabilities(model):
    options = {'resolutions': list(RESOLUTIONS[model]), 'output_formats': list(OUTPUT_FORMATS)}
    if model == SEEDANCE_26:
        options.update(
            ratios=list(RATIOS), durations_seconds=[-1, *range(4, MAX_SECONDS + 1)],
            omni_reference_task_types=list(TASK_TYPES), default_duration_seconds=-1,
            default_generate_audio=False, default_resolution='720p', default_output_format='mp4',
            default_ratio='adaptive', default_omni_reference_task_type='auto',
            max_image_inputs=MAX_INPUTS['reference_image'], max_video_inputs=MAX_INPUTS['reference_video'],
            max_audio_inputs=MAX_INPUTS['reference_audio'], max_aggregate_video_input_seconds=MAX_SECONDS,
            max_aggregate_audio_input_seconds=MAX_SECONDS, supports_generate_audio=True,
            supports_watermark=True, supports_seed=False, supports_camera_fixed=False,
        )
    return options


def check_reference_durations(references):
    """Check each media kind separately, including repeated selections of the same asset."""
    totals = {'audio': 0, 'video': 0}
    for kind, seconds in references:
        label = '音频' if kind == 'audio' else '视频'
        if seconds is None or not math.isfinite(seconds) or seconds <= 0:
            raise ValueError(f'无法读取参考{label}时长，请检查文件后重试')
        totals[kind] += seconds
        if totals[kind] > MAX_SECONDS + 1e-6:
            raise ValueError(f'Cupsy Seedance 2.6 参考{label}总时长不能超过 {MAX_SECONDS} 秒')
