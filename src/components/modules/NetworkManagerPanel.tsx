import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Folder,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  Network,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  UploadCloud,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { connectWorkspaceScopes } from '../../lib/firebase';
import { formatBytesLabel, processDeviceFile } from '../../lib/fileUpload';
import {
  createDriveNetwork,
  deleteDriveNetwork,
  deleteDriveNetworkItem,
  deleteDriveSavedCopy,
  generateDriveNetworkKey,
  grantDriveNetworkLead,
  lookupAndSubscribeNetworkByKey,
  publishDriveNetworkItem,
  revokeDriveNetworkLead,
  rotateDriveNetworkKey,
  saveNetworkItemPersonalCopy,
  setNetworkSubscriptionPinned,
  subscribeDriveNetworkItems,
  subscribeNetworkFromDirectory,
  syncFolderToDriveNetwork,
  unsubscribeFromNetwork,
  updateDriveNetworkMeta,
} from '../../lib/firestoreService';
import {
  computeSha256Hex,
  dataUrlToArrayBuffer,
  getBlobFromVault,
  saveBlobToVault,
} from '../../lib/hopeDriveVault';
import { uploadBinaryToGoogleDrive } from '../../lib/workspace';
import { ConfirmDialogState } from '../ConfirmModal';
import { IllustratedEmptyState, MemphisIllustration } from '../MemphisIllustration';
import { ToastKind } from '../../lib/roleTheme';
import {
  DriveFileType,
  DriveFolder,
  DriveNetwork,
  DriveNetworkDiscoveryMode,
  DriveNetworkItem,
  DriveNetworkLead,
  DriveNetworkScope,
  DriveNetworkSubscription,
  DriveResource,
  DriveSavedCopy,
  EffectivePermissions,
  School,
  UserProfile,
} from '../../types/academic';

export type NetworkManagerTab = 'discover' | 'saved' | 'studio';

interface NetworkManagerPanelProps {
  user: UserProfile;
  isStaff: boolean;
  isApprovedNetworkLead: boolean;
  schools: School[];
  allUsers: UserProfile[];
  permissions: EffectivePermissions;
  folders: DriveFolder[];
  resources: DriveResource[];
  networks: DriveNetwork[];
  subscriptions: DriveNetworkSubscription[];
  savedCopies: DriveSavedCopy[];
  networkLeads: DriveNetworkLead[];
  selectedNetworkId: string;
  onSelectNetworkId: (id: string) => void;
  activeSubTab?: NetworkManagerTab;
  onChangeSubTab?: (tab: NetworkManagerTab) => void;
  onOpenViewer: (item: DriveResource, initialMode?: 'preview' | 'edit') => Promise<void> | void;
  onVaultChanged: () => void;
  notify: (message: string, kind?: ToastKind) => void;
  askConfirm: (cfg: ConfirmDialogState) => void;
}

const SCOPE_LABELS: Record<DriveNetworkScope, string> = {
  SCHOOL: 'Campus Wide',
  DEPARTMENT: 'Department',
  PEER_CIRCLE: 'Peer Study Circle',
  CROSS_SCHOOL: 'Cross-School',
};

function formatShortDate(ts?: unknown): string {
  if (!ts) return 'Recent';
  try {
    const maybe = ts as { toDate?: () => Date; seconds?: number };
    const d =
      typeof maybe.toDate === 'function'
        ? maybe.toDate()
        : typeof maybe.seconds === 'number'
        ? new Date(maybe.seconds * 1000)
        : new Date(String(ts));
    if (Number.isNaN(d.getTime())) return 'Recent';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return 'Recent';
  }
}

function networkItemToResource(item: DriveNetworkItem, networkName: string): DriveResource {
  return {
    id: item.id,
    folderId: item.linkedFolderId || 'network',
    classId: 'network',
    className: networkName,
    title: item.title,
    fileType: item.fileType,
    mimeType: item.mimeType,
    url: item.url,
    driveFileId: item.driveFileId,
    localBlobKey: item.localBlobKey,
    contentHash: item.contentHash,
    sizeBytes: item.sizeBytes,
    sizeLabel: item.sizeLabel,
    summaryNotes: item.summaryNotes,
    aiTags: item.aiTags,
    visibility: 'SCHOOL',
    ownerId: item.authorId,
    ownerName: item.authorName,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

function savedCopyToResource(copy: DriveSavedCopy): DriveResource {
  return {
    id: copy.id,
    folderId: 'saved_copies',
    classId: 'saved_copies',
    className: `Saved · ${copy.sourceNetworkName}`,
    title: copy.title,
    fileType: copy.fileType,
    mimeType: copy.mimeType,
    url: copy.url,
    localBlobKey: copy.localBlobKey,
    contentHash: copy.contentHash,
    sizeBytes: copy.sizeBytes,
    sizeLabel: copy.sizeLabel,
    summaryNotes: copy.summaryNotes,
    visibility: 'SCHOOL',
    ownerId: copy.ownerId,
    ownerName: copy.ownerName,
    createdAt: copy.createdAt,
    updatedAt: copy.updatedAt,
  };
}

async function pinItemToLocalVault(item: DriveNetworkItem): Promise<{
  vaultKey: string;
  contentHash: string;
  sizeBytes: number;
  sizeLabel: string;
}> {
  const deterministicKey = item.localBlobKey || `net_${item.networkId}_${item.id}`;
  const existing = await getBlobFromVault(deterministicKey);
  if (existing) {
    return {
      vaultKey: deterministicKey,
      contentHash: existing.contentHash,
      sizeBytes: existing.sizeBytes,
      sizeLabel: formatBytesLabel(existing.sizeBytes),
    };
  }

  let buffer: ArrayBuffer;
  let mimeType = item.mimeType || 'text/plain';
  let textPreview = item.summaryNotes || '';

  if (item.url && item.url.startsWith('data:')) {
    const parsedBuffer = dataUrlToArrayBuffer(item.url);
    if (parsedBuffer) {
      buffer = parsedBuffer;
      const mimeMatch = item.url.match(/^data:([^;]+);/i);
      if (mimeMatch?.[1]) mimeType = mimeMatch[1];
    } else {
      const encoded = new TextEncoder().encode(textPreview || item.title);
      buffer = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
    }
  } else {
    const content =
      item.summaryNotes ||
      `${item.title}\n\nShared via Hope Drive Network (${item.folderLabel}).\nSource URL: ${item.url || 'N/A'}\n`;
    const encoded = new TextEncoder().encode(content);
    buffer = encoded.buffer.slice(encoded.byteOffset, encoded.byteOffset + encoded.byteLength);
    textPreview = content.slice(0, 5000);
  }

  const contentHash = item.contentHash || (await computeSha256Hex(buffer));
  await saveBlobToVault({
    key: deterministicKey,
    name: item.title,
    mimeType,
    sizeBytes: buffer.byteLength,
    contentHash,
    buffer,
    textPreview,
  });

  return {
    vaultKey: deterministicKey,
    contentHash,
    sizeBytes: buffer.byteLength,
    sizeLabel: formatBytesLabel(buffer.byteLength),
  };
}

export const NetworkManagerPanel: React.FC<NetworkManagerPanelProps> = ({
  user,
  isStaff,
  isApprovedNetworkLead,
  schools,
  allUsers,
  permissions,
  folders,
  resources,
  networks,
  subscriptions,
  savedCopies,
  networkLeads,
  selectedNetworkId,
  onSelectNetworkId,
  activeSubTab,
  onChangeSubTab,
  onOpenViewer,
  onVaultChanged,
  notify,
  askConfirm,
}) => {
  const canPublish = isStaff || isApprovedNetworkLead;
  const [internalTab, setInternalTab] = useState<NetworkManagerTab>('discover');
  const subTab = activeSubTab ?? internalTab;
  const setSubTab = (tab: NetworkManagerTab) => {
    setInternalTab(tab);
    onChangeSubTab?.(tab);
  };

  // Key Entry State
  const [keyInput, setKeyInput] = useState('');
  const [joiningByKey, setJoiningByKey] = useState(false);

  // Directory Filters
  const [dirSearch, setDirSearch] = useState('');
  const [dirSchool, setDirSchool] = useState('ALL');
  const [dirDept, setDirDept] = useState('ALL');
  const [dirScope, setDirScope] = useState<'ALL' | DriveNetworkScope>('ALL');

  // Channel Browser State
  const [channelItems, setChannelItems] = useState<DriveNetworkItem[]>([]);
  const [loadingChannelItems, setLoadingChannelItems] = useState(false);
  const [activeFolderLabel, setActiveFolderLabel] = useState<string>('ALL');
  const [channelSearch, setChannelSearch] = useState('');
  const [pinnedItemKeys, setPinnedItemKeys] = useState<Record<string, boolean>>({});
  const [pinningAll, setPinningAll] = useState(false);
  const [savingItemId, setSavingItemId] = useState<string>('');
  const [exportingItemId, setExportingItemId] = useState<string>('');

  // Quick Publish Inside Channel
  const [showPublishNote, setShowPublishNote] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteFolderLabel, setNoteFolderLabel] = useState('Lecture Notes');
  const [noteFileType, setNoteFileType] = useState<DriveFileType>('CODE');
  const [noteBody, setNoteBody] = useState('');
  const [publishingNote, setPublishingNote] = useState(false);
  const [syncFolderId, setSyncFolderId] = useState('');
  const [syncingFolder, setSyncingFolder] = useState(false);
  const channelUploadRef = useRef<HTMLInputElement>(null);

  // Saved Copies Filter
  const [savedSearch, setSavedSearch] = useState('');

  // Studio: Create Network State
  const [netName, setNetName] = useState('');
  const [netDesc, setNetDesc] = useState('');
  const [netDept, setNetDept] = useState(user.department || 'Science & STEM');
  const [netSubject, setNetSubject] = useState('');
  const [netSchoolId, setNetSchoolId] = useState(user.schoolId || schools[0]?.id || 'sch_kigali_stem');
  const [netScope, setNetScope] = useState<DriveNetworkScope>('DEPARTMENT');
  const [netDiscovery, setNetDiscovery] = useState<DriveNetworkDiscoveryMode>('DISCOVERABLE');
  const [netAllowCrossSchool, setNetAllowCrossSchool] = useState(true);
  const [netCustomKey, setNetCustomKey] = useState('');
  const [netLinkFolderIds, setNetLinkFolderIds] = useState<string[]>([]);
  const [creatingNetwork, setCreatingNetwork] = useState(false);
  const [issuedKeyBanner, setIssuedKeyBanner] = useState<{
    networkName: string;
    rawKey: string;
  } | null>(null);

  // Studio: Student Lead Assignment State (Staff Only)
  const [leadUid, setLeadUid] = useState('');
  const [leadDept, setLeadDept] = useState('Student Study Circle');
  const [savingLead, setSavingLead] = useState(false);

  const subscriptionMap = useMemo(() => {
    const map = new Map<string, DriveNetworkSubscription>();
    subscriptions.forEach((s) => map.set(s.networkId, s));
    return map;
  }, [subscriptions]);

  const savedCopySourceIds = useMemo(
    () => new Set(savedCopies.map((c) => `${c.sourceNetworkId}_${c.sourceItemId}`)),
    [savedCopies]
  );

  const activeNetwork = useMemo(
    () => networks.find((n) => n.id === selectedNetworkId) || null,
    [networks, selectedNetworkId]
  );

  // Subscribe to items when browsing an active channel
  useEffect(() => {
    if (!activeNetwork) {
      setChannelItems([]);
      return;
    }
    setLoadingChannelItems(true);
    setActiveFolderLabel('ALL');
    setChannelSearch('');
    const unsub = subscribeDriveNetworkItems(activeNetwork.id, (items) => {
      setChannelItems(items);
      setLoadingChannelItems(false);
    });
    return () => unsub();
  }, [activeNetwork?.id]);

  // Check IndexedDB vault pin state for current channel items
  useEffect(() => {
    if (channelItems.length === 0) {
      setPinnedItemKeys({});
      return;
    }
    let cancelled = false;
    Promise.all(
      channelItems.map(async (item) => {
        const key = item.localBlobKey || `net_${item.networkId}_${item.id}`;
        const found = await getBlobFromVault(key);
        return [item.id, Boolean(found)] as const;
      })
    ).then((entries) => {
      if (cancelled) return;
      const next: Record<string, boolean> = {};
      entries.forEach(([id, ok]) => {
        next[id] = ok;
      });
      setPinnedItemKeys(next);
    });
    return () => {
      cancelled = true;
    };
  }, [channelItems]);

  const departmentOptions = useMemo(() => {
    const set = new Set<string>();
    networks.forEach((n) => {
      if (n.department) set.add(n.department);
    });
    return Array.from(set).sort();
  }, [networks]);

  const discoverableNetworks = useMemo(() => {
    const q = dirSearch.trim().toLowerCase();
    return networks
      .filter((n) => n.status === 'ACTIVE' && (n.discoveryMode === 'DISCOVERABLE' || n.ownerId === user.uid || subscriptionMap.has(n.id)))
      .filter((n) => {
        if (dirSchool !== 'ALL' && n.schoolId !== dirSchool) return false;
        if (dirDept !== 'ALL' && n.department !== dirDept) return false;
        if (dirScope !== 'ALL' && n.networkScope !== dirScope) return false;
        if (!q) return true;
        return (
          n.name.toLowerCase().includes(q) ||
          n.description.toLowerCase().includes(q) ||
          n.department.toLowerCase().includes(q) ||
          n.subject.toLowerCase().includes(q) ||
          n.schoolName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [networks, dirSearch, dirSchool, dirDept, dirScope, user.uid, subscriptionMap]);

  const channelFolderGroups = useMemo(() => {
    const counts = new Map<string, number>();
    channelItems.forEach((it) => {
      const label = it.folderLabel || 'General Notes';
      counts.set(label, (counts.get(label) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [channelItems]);

  const filteredChannelItems = useMemo(() => {
    const q = channelSearch.trim().toLowerCase();
    return channelItems
      .filter((it) => (activeFolderLabel === 'ALL' ? true : (it.folderLabel || 'General Notes') === activeFolderLabel))
      .filter((it) => {
        if (!q) return true;
        return (
          it.title.toLowerCase().includes(q) ||
          it.authorName.toLowerCase().includes(q) ||
          (it.summaryNotes || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [channelItems, activeFolderLabel, channelSearch]);

  const filteredSavedCopies = useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    return savedCopies
      .filter((c) => {
        if (!q) return true;
        return (
          c.title.toLowerCase().includes(q) ||
          c.sourceNetworkName.toLowerCase().includes(q) ||
          (c.summaryNotes || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [savedCopies, savedSearch]);

  const manageableNetworks = useMemo(() => {
    if (user.role === 'ADMINISTRATOR') return networks;
    return networks.filter((n) => n.ownerId === user.uid);
  }, [networks, user.role, user.uid]);

  const candidateStudentsForLead = useMemo(() => {
    const existingUids = new Set(networkLeads.map((l) => l.uid));
    return allUsers
      .filter((u) => u.role === 'STUDENT' && !existingUids.has(u.uid))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [allUsers, networkLeads]);

  const handleJoinByKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyInput.trim()) return;
    setJoiningByKey(true);
    try {
      const joined = await lookupAndSubscribeNetworkByKey(
        user,
        keyInput,
        permissions.allowCrossSchoolSharing
      );
      setKeyInput('');
      onSelectNetworkId(joined.id);
      setSubTab('discover');
      notify(`Subscribed to "${joined.name}" via network key.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to unlock network key.', 'error');
    } finally {
      setJoiningByKey(false);
    }
  };

  const handleSubscribeDirectory = async (net: DriveNetwork) => {
    try {
      await subscribeNetworkFromDirectory(user, net, permissions.allowCrossSchoolSharing);
      onSelectNetworkId(net.id);
      notify(`Subscribed to "${net.name}".`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Subscription failed.', 'error');
    }
  };

  const handleUnsubscribe = (sub: DriveNetworkSubscription) => {
    askConfirm({
      title: 'Unsubscribe from Network',
      description: `Unsubscribe from "${sub.networkName}"? Any personal copies you saved to My Saved Copies will remain available.`,
      confirmLabel: 'Unsubscribe',
      variant: 'danger',
      onConfirm: async () => {
        await unsubscribeFromNetwork(sub.id);
        if (selectedNetworkId === sub.networkId) {
          onSelectNetworkId('');
        }
        notify(`Unsubscribed from "${sub.networkName}".`, 'info');
      },
    });
  };

  const handlePinSingleItem = async (item: DriveNetworkItem) => {
    try {
      await pinItemToLocalVault(item);
      setPinnedItemKeys((prev) => ({ ...prev, [item.id]: true }));
      onVaultChanged();
      notify(`Pinned "${item.title}" to offline device vault.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Offline pin failed.', 'error');
    }
  };

  const handlePinEntireChannel = async () => {
    if (!activeNetwork || channelItems.length === 0) return;
    setPinningAll(true);
    try {
      const pinnedMap: Record<string, boolean> = {};
      for (const item of channelItems) {
        await pinItemToLocalVault(item);
        pinnedMap[item.id] = true;
      }
      setPinnedItemKeys((prev) => ({ ...prev, ...pinnedMap }));
      const sub = subscriptionMap.get(activeNetwork.id);
      if (sub) {
        await setNetworkSubscriptionPinned(sub.id, true);
      }
      onVaultChanged();
      notify(`Pinned ${channelItems.length} resource(s) from "${activeNetwork.name}" for offline study.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Offline pinning failed.', 'error');
    } finally {
      setPinningAll(false);
    }
  };

  const handleSavePersonalCopy = async (item: DriveNetworkItem) => {
    if (!activeNetwork) return;
    setSavingItemId(item.id);
    try {
      const vaultInfo = await pinItemToLocalVault(item);
      setPinnedItemKeys((prev) => ({ ...prev, [item.id]: true }));
      await saveNetworkItemPersonalCopy(user, activeNetwork.name, item, {
        offlinePinned: true,
        localBlobKey: vaultInfo.vaultKey,
        contentHash: vaultInfo.contentHash,
        sizeBytes: vaultInfo.sizeBytes,
        sizeLabel: vaultInfo.sizeLabel,
      });
      onVaultChanged();
      notify(`Saved "${item.title}" to My Saved Copies (offline-ready).`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save personal copy.', 'error');
    } finally {
      setSavingItemId('');
    }
  };

  const handleExportToGoogleDrive = (item: {
    id: string;
    title: string;
    fileType: DriveFileType;
    mimeType?: string;
    url?: string;
    localBlobKey?: string;
    summaryNotes?: string;
  }) => {
    if (!permissions.canConnectWorkspaceTier1) {
      notify('Campus policy restricts Google Workspace export for this account.', 'info');
      return;
    }
    askConfirm({
      title: 'Save Copy to Google Drive',
      description: `Upload "${item.title}" directly to your connected Google Drive workspace?`,
      confirmLabel: 'Save to Google Drive',
      variant: 'primary',
      onConfirm: async () => {
        setExportingItemId(item.id);
        try {
          const vault = item.localBlobKey ? await getBlobFromVault(item.localBlobKey) : null;
          let fileBlobPart: BlobPart;
          let mime = item.mimeType || 'text/plain';
          if (vault) {
            fileBlobPart = vault.buffer;
            mime = vault.mimeType || mime;
          } else if (item.url?.startsWith('data:')) {
            const parsedBuffer = dataUrlToArrayBuffer(item.url);
            if (parsedBuffer) {
              fileBlobPart = parsedBuffer;
              const mimeMatch = item.url.match(/^data:([^;]+);/i);
              if (mimeMatch?.[1]) mime = mimeMatch[1];
            } else {
              fileBlobPart = item.summaryNotes || item.title;
            }
          } else {
            fileBlobPart = item.summaryNotes || `${item.title}\n${item.url || ''}`;
          }
          const file = new File([fileBlobPart], item.title, { type: mime });
          const uploaded = await uploadBinaryToGoogleDrive(file);
          notify(`Saved "${uploaded.name}" to your Google Drive.`, 'success');
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Google Drive export failed.';
          if (msg === 'WORKSPACE_AUTH_REQUIRED') {
            try {
              await connectWorkspaceScopes('picker_drive');
              notify('Google Drive connected. Click Save to Drive again to finish uploading.', 'info');
            } catch {
              notify('Google Drive authorization cancelled.', 'info');
            }
          } else {
            notify(msg, 'error');
          }
        } finally {
          setExportingItemId('');
        }
      },
    });
  };

  const handlePublishNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeNetwork || !noteTitle.trim()) return;
    setPublishingNote(true);
    try {
      const content = noteBody.trim() || `# ${noteTitle.trim()}\n\nShared study notes.`;
      const bytes = new TextEncoder().encode(content);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
      const hash = await computeSha256Hex(buffer);
      const vaultKey = `netpub_${Date.now()}_${hash.slice(0, 10)}`;
      const mimeType = noteFileType === 'CSV' ? 'text/csv' : noteFileType === 'CODE' ? 'text/markdown' : 'text/plain';
      await saveBlobToVault({
        key: vaultKey,
        name: noteTitle.trim(),
        mimeType,
        sizeBytes: buffer.byteLength,
        contentHash: hash,
        buffer,
        textPreview: content.slice(0, 5000),
      });
      await publishDriveNetworkItem(user, activeNetwork, {
        folderLabel: noteFolderLabel.trim() || 'Lecture Notes',
        title: noteTitle.trim(),
        fileType: noteFileType,
        mimeType,
        localBlobKey: vaultKey,
        contentHash: hash,
        sizeBytes: buffer.byteLength,
        sizeLabel: formatBytesLabel(buffer.byteLength),
        summaryNotes: content.slice(0, 5000),
      });
      setNoteTitle('');
      setNoteBody('');
      setShowPublishNote(false);
      onVaultChanged();
      notify(`Published "${noteTitle.trim()}" to "${activeNetwork.name}".`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to publish network note.', 'error');
    } finally {
      setPublishingNote(false);
    }
  };

  const handleUploadFilesToChannel = async (fileList: FileList) => {
    if (!activeNetwork) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;
    let uploadedCount = 0;
    for (const file of files) {
      try {
        const processed = await processDeviceFile(file);
        await publishDriveNetworkItem(user, activeNetwork, {
          folderLabel: noteFolderLabel.trim() || 'Shared Files',
          title: processed.name,
          fileType: processed.fileType,
          mimeType: processed.mimeType,
          url: processed.dataUrl,
          localBlobKey: processed.localBlobKey,
          contentHash: processed.contentHash,
          sizeBytes: processed.sizeBytes,
          sizeLabel: processed.sizeLabel,
          summaryNotes: processed.textContent,
        });
        uploadedCount += 1;
      } catch (err) {
        notify(err instanceof Error ? err.message : `Skipped ${file.name}`, 'info');
      }
    }
    if (uploadedCount > 0) {
      onVaultChanged();
      notify(`Uploaded ${uploadedCount} file(s) to "${activeNetwork.name}".`, 'success');
    }
  };

  const handleSyncCampusFolder = async () => {
    if (!activeNetwork || !syncFolderId) return;
    const folder = folders.find((f) => f.id === syncFolderId);
    if (!folder) return;
    setSyncingFolder(true);
    try {
      const folderRes = resources.filter((r) => r.folderId === folder.id);
      const added = await syncFolderToDriveNetwork(user, activeNetwork, folder, folderRes);
      notify(
        added > 0
          ? `Linked folder "${folder.name}" and published ${added} new item(s).`
          : `Folder "${folder.name}" is already synced with this network.`,
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Folder sync failed.', 'error');
    } finally {
      setSyncingFolder(false);
    }
  };

  const handleCreateNetwork = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!netName.trim()) return;
    setCreatingNetwork(true);
    try {
      const chosenSchool = schools.find((s) => s.id === netSchoolId);
      const linkedFolders = folders
        .filter((f) => netLinkFolderIds.includes(f.id))
        .map((folder) => ({
          folder,
          resources: resources.filter((r) => r.folderId === folder.id),
        }));

      const res = await createDriveNetwork(user, {
        name: netName.trim(),
        description: netDesc.trim() || `Shared study notes and resources for ${netDept.trim()}.`,
        department: netDept.trim() || 'General Studies',
        subject: netSubject.trim() || netDept.trim() || 'General',
        schoolId: chosenSchool?.id || user.schoolId || 'sch_kigali_stem',
        schoolName: chosenSchool?.name || user.schoolName || 'EduPulse Campus',
        networkScope: netScope,
        discoveryMode: netDiscovery,
        allowCrossSchool: netAllowCrossSchool,
        customKey: netCustomKey.trim() || undefined,
        linkedFolders,
      });

      // Automatically subscribe the publisher so it appears in their quick-jump list
      await subscribeNetworkFromDirectory(
        user,
        {
          id: res.networkId,
          name: netName.trim(),
          description: netDesc.trim(),
          department: netDept.trim() || 'General Studies',
          subject: netSubject.trim() || netDept.trim() || 'General',
          schoolId: chosenSchool?.id || user.schoolId || 'sch_kigali_stem',
          schoolName: chosenSchool?.name || user.schoolName || 'EduPulse Campus',
          networkScope: netScope,
          discoveryMode: netDiscovery,
          allowCrossSchool: netAllowCrossSchool,
          keyPreview: res.rawKey,
          keyHash: '',
          status: 'ACTIVE',
          ownerId: user.uid,
          ownerName: user.displayName,
          ownerRole: user.role,
        },
        true
      );

      setIssuedKeyBanner({ networkName: netName.trim(), rawKey: res.rawKey });
      setNetName('');
      setNetDesc('');
      setNetCustomKey('');
      setNetLinkFolderIds([]);
      notify(`Created network "${netName.trim()}" with key ${res.rawKey}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to create network.', 'error');
    } finally {
      setCreatingNetwork(false);
    }
  };

  const handleRotateKey = (net: DriveNetwork) => {
    askConfirm({
      title: 'Rotate Network Key',
      description: `Issue a fresh network key for "${net.name}"? The previous key will stop accepting new subscribers, while existing subscribers remain connected.`,
      confirmLabel: 'Rotate Key',
      variant: 'primary',
      onConfirm: async () => {
        const rawKey = await rotateDriveNetworkKey(user, net);
        setIssuedKeyBanner({ networkName: net.name, rawKey });
        notify(`New key issued for "${net.name}": ${rawKey}`, 'success');
      },
    });
  };

  const handleDeleteNetwork = (net: DriveNetwork) => {
    askConfirm({
      title: 'Delete Hope Drive Network',
      description: `Permanently delete "${net.name}" and all ${net.resourceCount || 0} shared item(s)? Personal copies saved by students remain untouched.`,
      confirmLabel: 'Delete Network',
      variant: 'danger',
      onConfirm: async () => {
        await deleteDriveNetwork(net);
        if (selectedNetworkId === net.id) onSelectNetworkId('');
        notify(`Deleted network "${net.name}".`, 'info');
      },
    });
  };

  const handleGrantStudentLead = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = allUsers.find((u) => u.uid === leadUid);
    if (!target) {
      notify('Select a student from the roster first.', 'info');
      return;
    }
    setSavingLead(true);
    try {
      await grantDriveNetworkLead(user, {
        uid: target.uid,
        displayName: target.displayName,
        email: target.email,
        schoolId: target.schoolId,
        schoolName: target.schoolName,
        department: leadDept.trim() || 'Student Study Circle',
      });
      setLeadUid('');
      notify(`Approved ${target.displayName} as a Hope Drive Student Network Lead.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to approve student lead.', 'error');
    } finally {
      setSavingLead(false);
    }
  };

  const inputCls =
    'rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/10 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500';

  const canManageChannel = (net: DriveNetwork) =>
    user.role === 'ADMINISTRATOR' || (canPublish && (net.ownerId === user.uid || isStaff));

  return (
    <div className="space-y-5">
      {/* Hidden multi-file upload input for Channel Browser */}
      <input
        ref={channelUploadRef}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.xlsx,.xls,.xlsm,.ods,.csv,.tsv,.ppt,.pptx,.html,.htm,.txt,.md,.json,.form.json,.ts,.tsx,.js,.py,.zip,.png,.jpg,.jpeg,.webp,.gif"
        onChange={(e) => {
          if (e.target.files) void handleUploadFilesToChannel(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Top Hub Header + Sub-Navigation */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <MemphisIllustration
            scene="drive_network"
            className="hidden h-16 w-24 shrink-0 sm:block"
            imgClassName="h-full w-full rounded-lg bg-white object-contain p-1 dark:bg-slate-800"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Network className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
              <h3 className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Hope Drive Network Manager
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Subscribe to school, departmental, and peer-shared note networks with a key or browse discoverable channels.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('discover')}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 font-medium transition ${
              subTab === 'discover'
                ? 'bg-white font-semibold text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
            }`}
          >
            Discover &amp; Subscribed ({subscriptions.length})
          </button>
          <button
            type="button"
            onClick={() => {
              onSelectNetworkId('');
              setSubTab('saved');
            }}
            className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 font-medium transition ${
              subTab === 'saved'
                ? 'bg-white font-semibold text-slate-900 shadow-xs dark:bg-slate-700 dark:text-slate-100'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
            }`}
          >
            My Saved Copies ({savedCopies.length})
          </button>
          {canPublish && (
            <button
              type="button"
              onClick={() => {
                onSelectNetworkId('');
                setSubTab('studio');
              }}
              className={`whitespace-nowrap shrink-0 rounded-md px-3 py-1.5 font-medium transition ${
                subTab === 'studio'
                  ? 'bg-white font-semibold text-blue-700 shadow-xs dark:bg-slate-700 dark:text-blue-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100'
              }`}
            >
              Publish &amp; Key Studio
            </button>
          )}
        </div>
      </div>

      {/* Network Key Access Bar */}
      <form
        onSubmit={handleJoinByKey}
        className="flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
          <KeyRound className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <span className="whitespace-nowrap">Join by Network Key</span>
        </div>
        <input
          value={keyInput}
          onChange={(e) => setKeyInput(e.target.value.toUpperCase())}
          placeholder="Enter school, department, or peer key (e.g. KSA-BIO-2026)"
          className={`min-w-[240px] flex-1 font-mono uppercase tracking-wide ${inputCls}`}
        />
        <button
          type="submit"
          disabled={joiningByKey || !keyInput.trim()}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          <Unlock className="h-3.5 w-3.5" />
          <span>{joiningByKey ? 'Verifying Key...' : 'Unlock & Subscribe'}</span>
        </button>
      </form>

      {/* SUBTAB 1: DISCOVER & CHANNEL BROWSER */}
      {subTab === 'discover' && activeNetwork && (
        <div className="space-y-4">
          {/* Active Channel Header */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <button
                  type="button"
                  onClick={() => onSelectNetworkId('')}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Back to Network Directory</span>
                </button>
                <h4 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  {activeNetwork.name}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400">{activeNetwork.description}</p>
                <div className="flex flex-wrap items-center gap-1.5 pt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">{activeNetwork.schoolName}</span>
                  <span>·</span>
                  <span>{activeNetwork.department}</span>
                  <span>·</span>
                  <span>{SCOPE_LABELS[activeNetwork.networkScope]}</span>
                  <span>·</span>
                  <span>Key {activeNetwork.keyPreview}</span>
                  <span>·</span>
                  <span>{channelItems.length} resource(s)</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {subscriptionMap.has(activeNetwork.id) ? (
                  <>
                    <button
                      type="button"
                      disabled={pinningAll || channelItems.length === 0}
                      onClick={handlePinEntireChannel}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <Pin className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                      <span>{pinningAll ? 'Pinning Offline...' : 'Pin All Offline'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const sub = subscriptionMap.get(activeNetwork.id);
                        if (sub) handleUnsubscribe(sub);
                      }}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/50"
                    >
                      <PinOff className="h-3.5 w-3.5" />
                      <span>Unsubscribe</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleSubscribeDirectory(activeNetwork)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Subscribe to Channel</span>
                  </button>
                )}
              </div>
            </div>

            {/* Publisher Controls inside Channel Browser */}
            {canManageChannel(activeNetwork) && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPublishNote((v) => !v)}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Publish Note</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => channelUploadRef.current?.click()}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    <UploadCloud className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                    <span>Upload File to Channel</span>
                  </button>
                </div>

                {isStaff && folders.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label="Select Hope Drive folder to sync"
                      value={syncFolderId}
                      onChange={(e) => setSyncFolderId(e.target.value)}
                      className={inputCls}
                    >
                      <option value="">Link Hope Drive folder...</option>
                      {folders
                        .filter((f) => f.visibility !== 'STAFF')
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.name}
                          </option>
                        ))}
                    </select>
                    <button
                      type="button"
                      disabled={!syncFolderId || syncingFolder}
                      onClick={handleSyncCampusFolder}
                      className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{syncingFolder ? 'Syncing...' : 'Sync Folder'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Inline Publish Note Form */}
          {canManageChannel(activeNetwork) && showPublishNote && (
            <form
              onSubmit={handlePublishNote}
              className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="sm:col-span-3 flex items-center justify-between">
                <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Publish Note to {activeNetwork.name}
                </span>
                <button
                  type="button"
                  onClick={() => setShowPublishNote(false)}
                  className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                >
                  Close
                </button>
              </div>
              <input
                required
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title (e.g. Week 4 Cellular Respiration Summary.md)"
                className={inputCls}
              />
              <input
                value={noteFolderLabel}
                onChange={(e) => setNoteFolderLabel(e.target.value)}
                placeholder="Virtual folder label (e.g. Lecture Notes)"
                className={inputCls}
              />
              <select
                value={noteFileType}
                onChange={(e) => setNoteFileType(e.target.value as DriveFileType)}
                className={inputCls}
              >
                <option value="CODE">Markdown / Code Note</option>
                <option value="DOC">Plain Text / Study Guide</option>
                <option value="CSV">CSV Data Table</option>
                <option value="HTML">HTML Interactive Snippet</option>
              </select>
              <textarea
                required
                rows={4}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="Paste revision notes, formulas, worked steps, or dataset rows..."
                className={`sm:col-span-3 font-mono ${inputCls}`}
              />
              <button
                type="submit"
                disabled={publishingNote}
                className="sm:col-span-3 rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {publishingNote ? 'Publishing Note...' : 'Publish to Network Channel'}
              </button>
            </form>
          )}

          {/* Folder Tabs + Channel Search */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setActiveFolderLabel('ALL')}
                className={`whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1.5 font-medium transition ${
                  activeFolderLabel === 'ALL'
                    ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                All Folders ({channelItems.length})
              </button>
              {channelFolderGroups.map(([label, count]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setActiveFolderLabel(label)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1.5 font-medium transition ${
                    activeFolderLabel === label
                      ? 'bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Folder className="h-3.5 w-3.5 text-amber-500" />
                  <span>{label}</span>
                  <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500 tabular-nums">({count})</span>
                </button>
              ))}
            </div>

            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={channelSearch}
                onChange={(e) => setChannelSearch(e.target.value)}
                placeholder="Filter channel notes..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          {/* Channel Resources Table */}
          {loadingChannelItems ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              Loading networked notes and departmental folders...
            </div>
          ) : filteredChannelItems.length === 0 ? (
            <IllustratedEmptyState
              scene="drive_network"
              title="No networked notes in this folder yet"
              description={
                canManageChannel(activeNetwork)
                  ? 'Use Publish Note, Upload File, or Sync Folder above to populate this channel.'
                  : 'Channel publishers have not added notes to this folder yet.'
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full min-w-[740px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-4 py-2.5">Resource</th>
                    <th className="px-3 py-2.5">Folder</th>
                    <th className="px-3 py-2.5">Author</th>
                    <th className="px-3 py-2.5 text-right">Size</th>
                    <th className="px-3 py-2.5">Offline</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredChannelItems.map((item) => {
                    const isPinned = Boolean(pinnedItemKeys[item.id]);
                    const isSaved = savedCopySourceIds.has(`${item.networkId}_${item.id}`);
                    const canDeleteItem =
                      user.role === 'ADMINISTRATOR' ||
                      item.authorId === user.uid ||
                      activeNetwork.ownerId === user.uid;

                    return (
                      <tr key={item.id} className="h-11 hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                        <td className="max-w-xs px-4 py-2">
                          <button
                            type="button"
                            onClick={() =>
                              void onOpenViewer(networkItemToResource(item, activeNetwork.name), 'preview')
                            }
                            className="text-left font-medium text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                          >
                            {item.title}
                          </button>
                          <div className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                            {item.fileType} · Updated {formatShortDate(item.updatedAt || item.createdAt)}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400">{item.folderLabel}</td>
                        <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400">{item.authorName}</td>
                        <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                          {item.sizeLabel}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px]">
                          {isPinned ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                              <Check className="h-3 w-3" />
                              <span>Pinned</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handlePinSingleItem(item)}
                              className="whitespace-nowrap text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-400"
                            >
                              Pin Offline
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void onOpenViewer(networkItemToResource(item, activeNetwork.name), 'preview')
                              }
                              className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              disabled={savingItemId === item.id}
                              onClick={() => void handleSavePersonalCopy(item)}
                              className={`whitespace-nowrap shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                                isSaved
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                  : 'border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950/80'
                              }`}
                            >
                              {savingItemId === item.id ? 'Saving...' : isSaved ? 'Saved Copy' : 'Save Copy'}
                            </button>
                            <button
                              type="button"
                              disabled={exportingItemId === item.id}
                              onClick={() => handleExportToGoogleDrive(item)}
                              title="Save copy to Google Drive"
                              className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-emerald-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-emerald-400"
                            >
                              <HardDrive className="h-3.5 w-3.5" />
                            </button>
                            {canDeleteItem && (
                              <button
                                type="button"
                                onClick={() =>
                                  askConfirm({
                                    title: 'Remove Network Resource',
                                    description: `Remove "${item.title}" from "${activeNetwork.name}"?`,
                                    confirmLabel: 'Remove',
                                    variant: 'danger',
                                    onConfirm: async () => {
                                      await deleteDriveNetworkItem(activeNetwork, item.id);
                                      notify(`Removed "${item.title}".`, 'info');
                                    },
                                  })
                                }
                                title="Remove from network"
                                className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'discover' && !activeNetwork && (
        <div className="space-y-5">
          {/* Subscribed Channels Strip */}
          {subscriptions.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Subscribed Networks ({subscriptions.length})
                </h4>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {subscriptions.filter((s) => s.pinnedOffline).length} offline-pinned
                </span>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {subscriptions.map((sub) => {
                  const net = networks.find((n) => n.id === sub.networkId);
                  return (
                    <div
                      key={sub.id}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 transition hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-600"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          <span className="truncate">
                            {sub.schoolName} · {sub.department}
                          </span>
                          <span className={sub.pinnedOffline ? 'font-semibold text-emerald-700 dark:text-emerald-400 shrink-0' : 'text-slate-400 shrink-0'}>
                            {sub.pinnedOffline ? 'Offline Pinned' : sub.joinedVia === 'KEY' ? 'Joined via Key' : 'Directory'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectNetworkId(sub.networkId)}
                          className="mt-1.5 text-left font-display text-sm font-bold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                        >
                          {sub.networkName}
                        </button>
                        {net && (
                          <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">{net.description}</p>
                        )}
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {net ? `${net.resourceCount || 0} items` : 'Active Channel'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectNetworkId(sub.networkId)}
                            className="whitespace-nowrap shrink-0 rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                          >
                            Open Channel
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUnsubscribe(sub)}
                            title="Unsubscribe"
                            className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Discoverable Directory Filters */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Discoverable School &amp; Departmental Networks
              </h4>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {discoverableNetworks.length} channel(s) available
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={dirSearch}
                  onChange={(e) => setDirSearch(e.target.value)}
                  placeholder="Search channels by subject, department, or school..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
                />
              </div>

              <select
                aria-label="Filter by campus"
                value={dirSchool}
                onChange={(e) => setDirSchool(e.target.value)}
                className={inputCls}
              >
                <option value="ALL">All Campuses</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by department"
                value={dirDept}
                onChange={(e) => setDirDept(e.target.value)}
                className={inputCls}
              >
                <option value="ALL">All Departments</option>
                {departmentOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by scope"
                value={dirScope}
                onChange={(e) => setDirScope(e.target.value as 'ALL' | DriveNetworkScope)}
                className={inputCls}
              >
                <option value="ALL">All Scopes</option>
                <option value="SCHOOL">Campus Wide</option>
                <option value="DEPARTMENT">Department</option>
                <option value="PEER_CIRCLE">Peer Study Circle</option>
                <option value="CROSS_SCHOOL">Cross-School</option>
              </select>
            </div>

            {discoverableNetworks.length === 0 ? (
              <IllustratedEmptyState
                scene="drive_network"
                title="No matching discoverable networks"
                description="Adjust your filters above, enter a private Network Key, or launch a channel in Publish & Key Studio."
              />
            ) : (
              <div className="divide-y divide-slate-200 overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                {discoverableNetworks.map((net) => {
                  const isSubscribed = subscriptionMap.has(net.id);
                  const crossSchoolLocked =
                    !net.allowCrossSchool &&
                    Boolean(net.schoolId) &&
                    Boolean(user.schoolId) &&
                    net.schoolId !== user.schoolId &&
                    user.role !== 'ADMINISTRATOR';

                  return (
                    <div
                      key={net.id}
                      className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectNetworkId(net.id)}
                            className="font-display text-sm font-bold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                          >
                            {net.name}
                          </button>
                          {net.discoveryMode === 'KEY_ONLY' && (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                              <Lock className="h-3 w-3" />
                              <span>Key-Only</span>
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">{net.description}</p>
                        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          <span>{net.schoolName}</span>
                          <span>·</span>
                          <span>{net.department}</span>
                          <span>·</span>
                          <span>{SCOPE_LABELS[net.networkScope]}</span>
                          <span>·</span>
                          <span>By {net.ownerName}</span>
                          <span>·</span>
                          <span>{net.resourceCount || 0} resource(s)</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {crossSchoolLocked ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Home Campus Only</span>
                          </span>
                        ) : isSubscribed ? (
                          <button
                            type="button"
                            onClick={() => onSelectNetworkId(net.id)}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-950/80"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Subscribed · Browse</span>
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onSelectNetworkId(net.id)}
                              className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              Preview
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleSubscribeDirectory(net)}
                              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Subscribe</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: MY SAVED COPIES */}
      {subTab === 'saved' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
              <BookmarkCheck className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
              <span>
                Personal copies saved from subscribed networks stay accessible even if a channel rotates its key.
              </span>
            </div>
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={savedSearch}
                onChange={(e) => setSavedSearch(e.target.value)}
                placeholder="Search saved copies..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none focus:border-blue-600 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:placeholder:text-slate-500"
              />
            </div>
          </div>

          {filteredSavedCopies.length === 0 ? (
            <IllustratedEmptyState
              scene="drive_empty"
              title="No saved copies yet"
              description="Open any subscribed network channel and click Save Copy on notes or resources you want to keep."
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full min-w-[720px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
                    <th className="px-4 py-2.5">Saved Resource</th>
                    <th className="px-3 py-2.5">Source Network</th>
                    <th className="px-3 py-2.5 text-right">Size</th>
                    <th className="px-3 py-2.5">Vault Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSavedCopies.map((copy) => (
                    <tr key={copy.id} className="h-11 hover:bg-slate-50/70 dark:hover:bg-slate-800/50">
                      <td className="max-w-xs px-4 py-2">
                        <button
                          type="button"
                          onClick={() => void onOpenViewer(savedCopyToResource(copy), 'preview')}
                          className="text-left font-medium text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                        >
                          {copy.title}
                        </button>
                        <div className="font-mono text-[10px] text-slate-400 dark:text-slate-500">
                          {copy.fileType} · Saved {formatShortDate(copy.createdAt)}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-[11px] text-slate-600 dark:text-slate-400">{copy.sourceNetworkName}</td>
                      <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
                        {copy.sizeLabel}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px]">
                        <span className={copy.offlinePinned ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}>
                          {copy.offlinePinned ? 'Offline Ready' : 'Cloud Metadata'}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => void onOpenViewer(savedCopyToResource(copy), 'preview')}
                            className="whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            disabled={exportingItemId === copy.id}
                            onClick={() => handleExportToGoogleDrive(copy)}
                            title="Save copy to Google Drive"
                            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                          >
                            <HardDrive className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                            <span>Drive</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              askConfirm({
                                title: 'Remove Saved Copy',
                                description: `Remove "${copy.title}" from My Saved Copies?`,
                                confirmLabel: 'Remove',
                                variant: 'danger',
                                onConfirm: async () => {
                                  await deleteDriveSavedCopy(copy.id);
                                  notify(`Removed "${copy.title}".`, 'info');
                                },
                              })
                            }
                            className="rounded-md p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                            title="Remove copy"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: PUBLISH & KEY STUDIO */}
      {subTab === 'studio' && canPublish && (
        <div className="space-y-5">
          {issuedKeyBanner && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-5 py-4 dark:border-emerald-800 dark:bg-emerald-950/40">
              <div>
                <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Network Key Issued for {issuedKeyBanner.networkName}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <code className="rounded border border-emerald-200 bg-white px-2.5 py-1 font-mono text-sm font-bold tracking-wider text-emerald-800 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300">
                    {issuedKeyBanner.rawKey}
                  </code>
                  <span className="text-[11px] text-emerald-800 dark:text-emerald-300">
                    Share this key with students so they can unlock &amp; subscribe.
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(issuedKeyBanner.rawKey);
                  notify('Copied network key to clipboard.', 'success');
                }}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copy Key</span>
              </button>
            </div>
          )}

          {/* Create Network Channel Form */}
          <form
            onSubmit={handleCreateNetwork}
            className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Create Shared Hope Drive Network &amp; Issue Key
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Link existing Hope Drive folders or publish fresh peer/departmental study notes.
                </p>
              </div>
              <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400">
                {isStaff ? user.role : 'APPROVED STUDENT LEAD'}
              </span>
            </div>

            <input
              required
              value={netName}
              onChange={(e) => setNetName(e.target.value)}
              placeholder="Network name (e.g. S3 Physics Mechanics Study Hub)"
              className={`sm:col-span-2 ${inputCls}`}
            />
            <select
              value={netSchoolId}
              onChange={(e) => setNetSchoolId(e.target.value)}
              disabled={user.role !== 'ADMINISTRATOR'}
              className={inputCls}
            >
              {schools.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              {schools.length === 0 && (
                <option value={user.schoolId || 'sch_kigali_stem'}>
                  {user.schoolName || 'EduPulse Campus'}
                </option>
              )}
            </select>

            <input
              required
              value={netDept}
              onChange={(e) => setNetDept(e.target.value)}
              placeholder="Department (e.g. Physics, Computer Science)"
              className={inputCls}
            />
            <input
              value={netSubject}
              onChange={(e) => setNetSubject(e.target.value)}
              placeholder="Subject focus (optional)"
              className={inputCls}
            />
            <select
              value={netScope}
              onChange={(e) => setNetScope(e.target.value as DriveNetworkScope)}
              className={inputCls}
            >
              <option value="DEPARTMENT">Scope: Department</option>
              <option value="SCHOOL">Scope: Campus Wide</option>
              <option value="PEER_CIRCLE">Scope: Peer Study Circle</option>
              <option value="CROSS_SCHOOL">Scope: Cross-School</option>
            </select>

            <select
              value={netDiscovery}
              onChange={(e) => setNetDiscovery(e.target.value as DriveNetworkDiscoveryMode)}
              className={inputCls}
            >
              <option value="DISCOVERABLE">Directory: Discoverable + Key</option>
              <option value="KEY_ONLY">Directory: Private Key-Only</option>
            </select>
            <div className="flex items-center gap-1.5">
              <input
                value={netCustomKey}
                onChange={(e) => setNetCustomKey(e.target.value.toUpperCase())}
                placeholder="Custom key (or auto-generate)"
                className={`min-w-0 flex-1 font-mono uppercase ${inputCls}`}
              />
              <button
                type="button"
                onClick={() => setNetCustomKey(generateDriveNetworkKey(netDept || 'NET'))}
                className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Generate
              </button>
            </div>
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 dark:border-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={netAllowCrossSchool}
                onChange={(e) => setNetAllowCrossSchool(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
              />
              <span>Allow Cross-School Subscribers</span>
            </label>

            <textarea
              rows={2}
              value={netDesc}
              onChange={(e) => setNetDesc(e.target.value)}
              placeholder="Describe the notes, past papers, or study guides included in this network..."
              className={`sm:col-span-3 ${inputCls}`}
            />

            {isStaff && folders.filter((f) => f.visibility !== 'STAFF').length > 0 && (
              <div className="sm:col-span-3 space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/60">
                <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                  Link Existing Hope Drive Folders (optional — publishes non-staff files immediately)
                </div>
                <div className="flex flex-wrap gap-2">
                  {folders
                    .filter((f) => f.visibility !== 'STAFF')
                    .map((f) => {
                      const checked = netLinkFolderIds.includes(f.id);
                      return (
                        <label
                          key={f.id}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] ${
                            checked
                              ? 'border-blue-600 bg-blue-50 font-semibold text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNetLinkFolderIds((prev) =>
                                checked ? prev.filter((id) => id !== f.id) : [...prev, f.id]
                              )
                            }
                            className="h-3 w-3"
                          />
                          <Folder className="h-3 w-3 text-amber-500" />
                          <span>{f.name}</span>
                        </label>
                      );
                    })}
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={creatingNetwork}
              className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>{creatingNetwork ? 'Creating Network & Hashing Key...' : 'Create Network & Issue Key'}</span>
            </button>
          </form>

          {/* Managed Networks & Keys Table */}
          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                Published Networks &amp; Key Rotation ({manageableNetworks.length})
              </h4>
            </div>
            {manageableNetworks.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                No networks published by your account yet. Use the form above to launch your first channel.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {manageableNetworks.map((net) => (
                  <div
                    key={net.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectNetworkId(net.id);
                          setSubTab('discover');
                        }}
                        className="font-display text-sm font-bold text-slate-900 hover:text-blue-700 hover:underline dark:text-slate-100 dark:hover:text-blue-400"
                      >
                        {net.name}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>{net.keyPreview}</span>
                        <span>·</span>
                        <span>{net.discoveryMode}</span>
                        <span>·</span>
                        <span>{net.status}</span>
                        <span>·</span>
                        <span>{net.resourceCount || 0} item(s)</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectNetworkId(net.id);
                          setSubTab('discover');
                        }}
                        className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        Open &amp; Publish
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateDriveNetworkMeta(net, {
                            discoveryMode: net.discoveryMode === 'DISCOVERABLE' ? 'KEY_ONLY' : 'DISCOVERABLE',
                          })
                            .then(() => notify('Updated channel discovery mode.', 'success'))
                            .catch((err) => notify(err instanceof Error ? err.message : 'Unable to update channel.', 'error'))
                        }
                        className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        {net.discoveryMode === 'DISCOVERABLE' ? 'Make Key-Only' : 'Make Discoverable'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRotateKey(net)}
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950/80"
                      >
                        <RefreshCw className="h-3 w-3" />
                        <span>Rotate Key</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteNetwork(net)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400"
                        title="Delete network"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Staff-Only: Approve Student Leads */}
          {isStaff && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
              <div>
                <h4 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  <Users className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                  <span>Approved Student Network Leads ({networkLeads.length})</span>
                </h4>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Teachers and Administrators can authorize trusted Student Leads to create network keys and curate peer study channels.
                </p>
              </div>

              <form onSubmit={handleGrantStudentLead} className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  aria-label="Select student to approve as network lead"
                  value={leadUid}
                  onChange={(e) => setLeadUid(e.target.value)}
                  className={`min-w-[240px] flex-1 ${inputCls}`}
                >
                  <option value="">Select student from campus roster...</option>
                  {candidateStudentsForLead.map((st) => (
                    <option key={st.uid} value={st.uid}>
                      {st.displayName} ({st.email})
                    </option>
                  ))}
                </select>
                <input
                  value={leadDept}
                  onChange={(e) => setLeadDept(e.target.value)}
                  placeholder="Department / Study Circle"
                  className={inputCls}
                />
                <button
                  type="submit"
                  disabled={savingLead || !leadUid}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-slate-900 px-3.5 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>{savingLead ? 'Authorizing...' : 'Approve Student Lead'}</span>
                </button>
              </form>

              {networkLeads.length > 0 && (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {networkLeads.map((lead) => (
                    <div
                      key={lead.uid}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">{lead.displayName}</div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {lead.email} · {lead.department || 'General'} · Approved by {lead.grantedByName}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          askConfirm({
                            title: 'Revoke Student Lead Access',
                            description: `Revoke Network Manager publishing privileges for ${lead.displayName}?`,
                            confirmLabel: 'Revoke',
                            variant: 'danger',
                            onConfirm: async () => {
                              await revokeDriveNetworkLead(user, lead.uid);
                              notify(`Revoked Network Lead privileges for ${lead.displayName}.`, 'info');
                            },
                          })
                        }
                        className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400 dark:hover:bg-rose-950/60"
                      >
                        <UserMinus className="h-3 w-3" />
                        <span>Revoke</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
