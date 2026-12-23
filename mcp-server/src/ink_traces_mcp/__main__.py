"""Run the local stdio server or check an agent token without generating media."""
import argparse
import asyncio
import logging
import sys

from .client import Platform, Settings
from .files import ToolFailure
from .server import create_server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='Verify access, then exit')
    args = parser.parse_args()
    logging.getLogger('httpx').setLevel(logging.WARNING)
    try:
        platform = Platform(Settings.load())
        if args.check:
            agent = asyncio.run(platform.access())
            print('Ink Traces Agent API v1 OK')
            print('Scopes:', ', '.join(agent['scopes']))
        else:
            create_server(platform).run(transport='stdio')
    except ToolFailure as exc:
        sys.exit(str(exc))


if __name__ == '__main__':
    main()
