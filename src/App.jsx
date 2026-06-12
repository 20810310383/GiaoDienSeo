import React, { useState, useEffect, useRef } from 'react';
import {
  Layout, Menu, Typography, Card, Table, Tag, Button, Space, Modal, Form,
  Input, InputNumber, Tabs, Statistic, Row, Col, Tooltip, Badge, Popconfirm, message, Pagination
} from 'antd';
import {
  DashboardOutlined, GlobalOutlined, CodeOutlined, PlayCircleOutlined,
  PauseCircleOutlined, DeleteOutlined, PlusOutlined, ThunderboltOutlined,
  CheckCircleOutlined, SyncOutlined, ExclamationCircleOutlined, ClearOutlined,
  FundOutlined, ClockCircleOutlined, RetweetOutlined
} from '@ant-design/icons';
import axios from 'axios';
import { io } from 'socket.io-client';

const { Header, Content, Footer } = Layout;
const { Title, Text } = Typography;

const API_BASE = import.meta.env.VITE_API_BASE
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL

function HourlyClicksChart({ data }) {
  if (!data || data.length === 0) return <div style={{ color: 'var(--text-secondary)', textAlign: 'center', padding: '40px 0' }}>Chưa có dữ liệu thống kê.</div>;

  const width = 1000;
  const height = 180;
  const paddingLeft = 50;
  const paddingRight = 30;
  const paddingTop = 20;
  const paddingBottom = 30;

  const chartWidth = width - paddingLeft - paddingRight;
  const chartHeight = height - paddingTop - paddingBottom;

  // Find max clicks to scale
  const maxClicks = Math.max(...data.map(d => d.clicks), 5); // default min 5 for nice scaling

  // Calculate coordinates
  const points = data.map((d, i) => {
    const x = paddingLeft + (i / 23) * chartWidth;
    const y = height - paddingBottom - (d.clicks / maxClicks) * chartHeight;
    return { x, y, clicks: d.clicks, hour: d.hour };
  });

  // SVG Line path
  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

  // SVG Area path (for gradient fill below the line)
  const areaPath = `${linePath} L ${points[points.length - 1].x} ${height - paddingBottom} L ${points[0].x} ${height - paddingBottom} Z`;

  // Horizontal Grid Lines (e.g. 4 levels)
  const gridLevels = 4;
  const gridLines = [];
  for (let i = 0; i <= gridLevels; i++) {
    const val = Math.round((maxClicks / gridLevels) * i);
    const y = height - paddingBottom - (val / maxClicks) * chartHeight;
    gridLines.push({ y, val });
  }

  // Label ticks for X-axis (every 2 hours)
  const xTicks = points.filter((_, i) => i % 2 === 0);

  return (
    <div style={{ position: 'relative', width: '100%', overflowX: 'auto', padding: '10px 0' }}>
      <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} style={{ overflow: 'visible' }}>
        <defs>
          {/* Gradient for area fill */}
          <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-primary)" stopOpacity="0.4" />
            <stop offset="100%" stopColor="var(--color-primary)" stopOpacity="0.0" />
          </linearGradient>
          {/* Glow filter */}
          <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        {/* Grid Lines */}
        {gridLines.map((gl, i) => (
          <g key={i}>
            <line
              x1={paddingLeft}
              y1={gl.y}
              x2={width - paddingRight}
              y2={gl.y}
              stroke="rgba(255, 255, 255, 0.05)"
              strokeDasharray="4 4"
            />
            <text
              x={paddingLeft - 10}
              y={gl.y + 4}
              fill="var(--text-secondary)"
              fontSize="10px"
              textAnchor="end"
            >
              {gl.val}
            </text>
          </g>
        ))}

        {/* X-axis line */}
        <line
          x1={paddingLeft}
          y1={height - paddingBottom}
          x2={width - paddingRight}
          y2={height - paddingBottom}
          stroke="rgba(255, 255, 255, 0.1)"
        />

        {/* Gradient Area Fill */}
        <path d={areaPath} fill="url(#chartGradient)" />

        {/* Main Line */}
        <path
          d={linePath}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          style={{ stroke: 'var(--color-primary)', filter: 'url(#glow)' }}
        />

        {/* Data points (interactive dots) */}
        {points.map((p, i) => (
          <g key={i} className="chart-dot-group">
            <circle
              cx={p.x}
              cy={p.y}
              r="4"
              fill="var(--bg-secondary)"
              stroke="var(--color-primary)"
              strokeWidth="2"
              style={{ transition: 'all 0.2s', cursor: 'pointer' }}
            />
            {/* Tooltip on hover */}
            <title>{`${p.hour} - ${p.clicks} clicks`}</title>
          </g>
        ))}

        {/* X-axis Labels */}
        {xTicks.map((tick, i) => (
          <text
            key={i}
            x={tick.x}
            y={height - paddingBottom + 18}
            fill="var(--text-secondary)"
            fontSize="10px"
            textAnchor="middle"
          >
            {tick.hour}
          </text>
        ))}
      </svg>
    </div>
  );
}

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [campaigns, setCampaigns] = useState([]);
  const [proxies, setProxies] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [activeNodes, setActiveNodes] = useState([]);
  const [hourlyStats, setHourlyStats] = useState([]);
  const [gridPage, setGridPage] = useState(1);
  const gridPageSize = 20;

  // Modals
  const [isCampaignModalOpen, setIsCampaignModalOpen] = useState(false);
  const [isProxyModalOpen, setIsProxyModalOpen] = useState(false);
  const [editingCampaign, setEditingCampaign] = useState(null);

  // Forms
  const [campaignForm] = Form.useForm();
  const [proxyForm] = Form.useForm();

  // Realtime Log Viewer
  const [selectedJob, setSelectedJob] = useState(null);
  const [jobLogs, setJobLogs] = useState([]);
  const terminalEndRef = useRef(null);
  const socketRef = useRef(null);

  // Stats
  const [activeWorkerCount, setActiveWorkerCount] = useState(0);
  const [rotatingStatus, setRotatingStatus] = useState(null);

  // Fetch rotating proxy status
  const fetchRotatingStatus = async () => {
    try {
      const res = await axios.get(`${API_BASE}/proxies/rotating/status`);
      setRotatingStatus(res.data);
    } catch (err) {
      console.error('Không thể tải trạng thái proxy xoay vòng:', err);
    }
  };

  const handleForceRotateProxy = async (index) => {
    try {
      message.loading({ content: `Đang yêu cầu xoay IP Proxy #${index + 1}...`, key: `rotate-proxy-${index}` });
      const res = await axios.post(`${API_BASE}/proxies/rotating/rotate`, { index });
      message.success({ content: `Xoay Proxy #${index + 1} thành công! IP mới đang được áp dụng.`, key: `rotate-proxy-${index}` });
      setRotatingStatus(res.data.status);
      fetchProxies();
    } catch (err) {
      message.error({ content: err.response?.data?.error || `Xoay proxy #${index + 1} thất bại`, key: `rotate-proxy-${index}` });
    }
  };

  // Fetch campaign list
  const fetchCampaigns = async () => {
    try {
      const res = await axios.get(`${API_BASE}/campaigns`);
      setCampaigns(res.data);
    } catch (err) {
      message.error('Không thể tải danh sách chiến dịch');
    }
  };

  // Fetch proxy list
  const fetchProxies = async () => {
    try {
      const res = await axios.get(`${API_BASE}/proxies`);
      setProxies(res.data);
    } catch (err) {
      message.error('Không thể tải danh sách proxy');
    }
  };

  // Fetch job list
  const fetchJobs = async () => {
    try {
      const res = await axios.get(`${API_BASE}/jobs`);
      setJobs(res.data);

      // Update active workers stat
      const activeRuns = res.data.filter(j => j.status === 'running').length;
      setActiveWorkerCount(activeRuns);

      // Initialize or sync activeNodes
      const gridJobs = res.data.slice(0, 16);
      setActiveNodes(prevNodes => {
        const merged = [...prevNodes];
        gridJobs.forEach(job => {
          const existingIdx = merged.findIndex(n => n.jobId === job._id);
          if (existingIdx === -1) {
            merged.push({
              jobId: job._id,
              campaignId: job.campaignId?._id || job.campaignId,
              campaignName: job.campaignId?.name || 'Chiến dịch',
              keyword: job.campaignId?.keyword || '',
              targetDomain: job.campaignId?.targetDomain || '',
              proxy: job.proxyId ? `${job.proxyId.host}:${job.proxyId.port}` : 'Local IP',
              level: job.status === 'success' ? 'success' : (job.status === 'failed' || job.status === 'captcha_blocked' ? 'error' : 'info'),
              message: job.logs && job.logs.length > 0 ? job.logs[job.logs.length - 1].message : '',
              botState: job.botState || job.status,
              status: job.status,
              updatedAt: new Date(job.completedAt || job.startedAt || Date.now())
            });
          } else {
            const existing = merged[existingIdx];
            if (job.status !== 'running' && existing.status === 'running') {
              merged[existingIdx] = {
                ...existing,
                status: job.status,
                botState: job.botState || job.status,
                message: job.logs && job.logs.length > 0 ? job.logs[job.logs.length - 1].message : existing.message,
                level: job.status === 'success' ? 'success' : (job.status === 'failed' || job.status === 'captcha_blocked' ? 'error' : 'info'),
                updatedAt: new Date(job.completedAt || Date.now())
              };
            }
          }
        });
        return merged.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)).slice(0, 24);
      });
    } catch (err) {
      message.error('Không thể tải lịch sử chạy');
    }
  };

  // Fetch hourly clicks stats
  const fetchHourlyStats = async () => {
    try {
      const res = await axios.get(`${API_BASE}/jobs/stats`);
      setHourlyStats(res.data);
    } catch (err) {
      console.error('Không thể tải thống kê click theo giờ:', err);
    }
  };

  // Rotate proxy for job and relaunch
  const handleRotateProxy = async (jobId) => {
    try {
      message.loading({ content: 'Đang xoay Proxy và chạy lại luồng...', key: `rotate-${jobId}` });
      const res = await axios.post(`${API_BASE}/jobs/${jobId}/rotate-proxy`);
      message.success({ content: 'Đã đổi Proxy và khởi chạy lại thành công!', key: `rotate-${jobId}` });

      // Update this job status to running/pending immediately in activeNodes
      setActiveNodes(prev => prev.map(n => {
        if (n.jobId === jobId) {
          return {
            ...n,
            status: 'pending',
            botState: 'launching',
            message: 'Đã yêu cầu xoay proxy. Đang khởi động lại...',
            level: 'info',
            updatedAt: new Date()
          };
        }
        return n;
      }));

      fetchJobs();
      fetchCampaigns();
      fetchHourlyStats();
    } catch (err) {
      message.error({ content: err.response?.data?.error || 'Không thể xoay proxy', key: `rotate-${jobId}` });
    }
  };

  // Rotate proxy for failed jobs and relaunch
  const handleRotateAllProxies = async () => {
    try {
      message.loading({ content: 'Đang đổi Proxy và chạy lại các luồng lỗi...', key: 'rotate-all' });
      const res = await axios.post(`${API_BASE}/jobs/rotate-proxy/all`);
      message.success({ content: res.data.message || 'Đã đổi Proxy và khởi chạy lại các luồng lỗi thành công!', key: 'rotate-all' });

      // Update jobs to launching state immediately in UI for failed ones only
      setActiveNodes(prev => prev.map(n => {
        if (n.status === 'failed' || n.status === 'captcha_blocked') {
          return {
            ...n,
            status: 'pending',
            botState: 'launching',
            message: 'Đã yêu cầu đổi proxy. Đang khởi khởi chạy lại luồng lỗi...',
            level: 'info',
            updatedAt: new Date()
          };
        }
        return n;
      }));

      fetchJobs();
      fetchCampaigns();
      fetchHourlyStats();
    } catch (err) {
      message.error({ content: err.response?.data?.error || 'Không thể đổi proxy hàng loạt', key: 'rotate-all' });
    }
  };

  // Pause all running jobs and campaigns
  const handlePauseAllJobs = async () => {
    try {
      message.loading({ content: 'Đang tạm dừng tất cả các luồng...', key: 'pause-all' });
      const res = await axios.post(`${API_BASE}/jobs/pause-all`);
      message.success({ content: res.data.message || 'Đã tạm dừng tất cả các luồng thành công!', key: 'pause-all' });

      // Update local state immediately
      fetchJobs();
      fetchCampaigns();
    } catch (err) {
      message.error({ content: err.response?.data?.error || 'Không thể tạm dừng tất cả các luồng', key: 'pause-all' });
    }
  };

  // Initial loads
  useEffect(() => {
    fetchCampaigns();
    fetchProxies();
    fetchJobs();
    fetchHourlyStats();
    fetchRotatingStatus();

    // Setup background interval to refresh jobs & stats
    const interval = setInterval(() => {
      fetchJobs();
      fetchCampaigns(); // Keep success/fail counts updated
      fetchHourlyStats();
      fetchRotatingStatus();
    }, 10000);

    return () => clearInterval(interval);
  }, []);

  // Local ticking for active countdowns
  useEffect(() => {
    const timer = setInterval(() => {
      setActiveNodes(prev => prev.map(node => {
        if (node.botState && node.botState.startsWith('onsite:')) {
          const seconds = parseInt(node.botState.split(':')[1], 10);
          if (seconds > 0) {
            return {
              ...node,
              botState: `onsite:${seconds - 1}`
            };
          }
        }
        return node;
      }));

      setRotatingStatus(prev => {
        if (prev && prev.enabled && Array.isArray(prev.rotators)) {
          return {
            ...prev,
            rotators: prev.rotators.map(r => {
              if (r.timeChangeRemain > 0) {
                return {
                  ...r,
                  timeChangeRemain: r.timeChangeRemain - 1
                };
              }
              return r;
            })
          };
        }
        return prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Adjust grid page if it exceeds maximum page limit due to length changes
  useEffect(() => {
    const maxPage = Math.ceil(activeNodes.length / gridPageSize);
    if (gridPage > maxPage && maxPage > 0) {
      setGridPage(maxPage);
    }
  }, [activeNodes.length]);

  // Socket setup for global updates and live logs
  useEffect(() => {
    socketRef.current = io(SOCKET_URL);

    // Global listeners
    socketRef.current.on('job_created', () => {
      fetchJobs();
      message.info('Tác vụ SEO mới đã được thêm vào hàng đợi');
    });

    socketRef.current.on('job_updated', () => {
      fetchJobs();
    });

    socketRef.current.on('job_finished', ({ status }) => {
      fetchJobs();
      fetchCampaigns();
      fetchHourlyStats();
      if (status === 'success') {
        message.success('Tác vụ giả lập SEO đã hoàn thành thành công!');
      } else {
        message.error(`Tác vụ kết thúc với trạng thái: ${status}`);
      }
    });

    socketRef.current.on('global_log', (data) => {
      setActiveNodes(prev => {
        const idx = prev.findIndex(n => n.jobId === data.jobId);
        const nodeData = {
          jobId: data.jobId,
          campaignId: data.campaignId,
          campaignName: data.campaignName,
          keyword: data.keyword,
          targetDomain: data.targetDomain,
          proxy: data.proxy,
          level: data.level,
          message: data.message,
          botState: data.botState,
          status: (data.botState === 'success' ? 'success' : (data.botState === 'failed' ? 'failed' : 'running')),
          updatedAt: new Date(data.timestamp || Date.now())
        };

        if (idx === -1) {
          return [nodeData, ...prev].slice(0, 24);
        } else {
          const next = [...prev];
          next[idx] = nodeData;
          return next;
        }
      });
    });

    socketRef.current.on('proxy_rotation_status', (status) => {
      setRotatingStatus(status);
    });

    socketRef.current.on('proxy_updated', () => {
      fetchProxies();
    });

    return () => {
      if (socketRef.current) socketRef.current.disconnect();
    };
  }, []);

  // Listen to single job logs when focused
  useEffect(() => {
    if (!selectedJob) return;

    // Fetch existing logs
    const fetchExistingLogs = async () => {
      try {
        const res = await axios.get(`${API_BASE}/jobs/${selectedJob._id}`);
        setJobLogs(res.data.logs || []);
      } catch (err) {
        message.error('Không thể tải chi tiết tác vụ');
      }
    };
    fetchExistingLogs();

    // Bind real-time log event
    const socket = socketRef.current;
    if (socket) {
      // Clear logs before connecting new listener
      socket.off(`logs:${selectedJob._id}`);

      socket.on(`logs:${selectedJob._id}`, (newLog) => {
        setJobLogs(prev => [...prev, newLog]);
      });
    }

    return () => {
      if (socket && selectedJob) {
        socket.off(`logs:${selectedJob._id}`);
      }
    };
  }, [selectedJob]);

  // Terminal scroll to bottom
  useEffect(() => {
    if (terminalEndRef.current) {
      terminalEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [jobLogs]);

  // Campaign handlers
  const handleCreateOrUpdateCampaign = async (values) => {
    try {
      if (editingCampaign) {
        await axios.put(`${API_BASE}/campaigns/${editingCampaign._id}`, values);
        message.success('Cập nhật chiến dịch thành công');
      } else {
        await axios.post(`${API_BASE}/campaigns`, values);
        message.success('Tạo chiến dịch thành công');
      }
      setIsCampaignModalOpen(false);
      campaignForm.resetFields();
      setEditingCampaign(null);
      fetchCampaigns();
    } catch (err) {
      message.error(err.response?.data?.error || 'Lưu cấu hình chiến dịch thất bại');
    }
  };

  const handleToggleCampaign = async (id) => {
    try {
      await axios.patch(`${API_BASE}/campaigns/${id}/toggle`);
      fetchCampaigns();
      message.success('Thay đổi trạng thái chiến dịch thành công');
    } catch (err) {
      message.error('Không thể thay đổi trạng thái chiến dịch');
    }
  };

  const handleDeleteCampaign = async (id) => {
    try {
      await axios.delete(`${API_BASE}/campaigns/${id}`);
      fetchCampaigns();
      message.success('Đã xóa chiến dịch');
    } catch (err) {
      message.error('Xóa chiến dịch thất bại');
    }
  };

  const handleManualTrigger = async (campaignId) => {
    try {
      message.loading({ content: 'Đang gửi yêu cầu khởi chạy tác vụ...', key: 'trigger' });
      const res = await axios.post(`${API_BASE}/jobs/trigger`, { campaignId });
      message.success({ content: 'Đã thêm tác vụ vào hàng đợi chạy thành công!', key: 'trigger' });

      // Auto switch to logs view
      setSelectedJob(res.data.job);
      setActiveTab('logs');
      fetchJobs();
    } catch (err) {
      message.error({ content: err.response?.data?.error || 'Khởi chạy tác vụ thất bại', key: 'trigger' });
    }
  };

  // Proxy handlers
  const handleBulkAddProxies = async (values) => {
    try {
      const res = await axios.post(`${API_BASE}/proxies/bulk`, values);
      message.success(res.data.message);
      setIsProxyModalOpen(false);
      proxyForm.resetFields();
      fetchProxies();
    } catch (err) {
      message.error(err.response?.data?.error || 'Nhập danh sách proxy thất bại');
    }
  };

  const handleDeleteProxy = async (id) => {
    try {
      await axios.delete(`${API_BASE}/proxies/${id}`);
      fetchProxies();
      message.success('Đã xóa proxy');
    } catch (err) {
      message.error('Xóa proxy thất bại');
    }
  };

  const handleTestProxy = async (id) => {
    try {
      message.loading({ content: 'Đang kiểm tra kết nối proxy...', key: `test-${id}` });
      const res = await axios.post(`${API_BASE}/proxies/${id}/test`);
      fetchProxies();
      message.success({
        content: `Thành công! Độ trễ: ${res.data.responseTime}. IP chiều đi: ${res.data.ip}`,
        key: `test-${id}`,
        duration: 4
      });
    } catch (err) {
      fetchProxies();
      message.error({
        content: `Kiểm tra thất bại: ${err.response?.data?.error || 'timeout'}`,
        key: `test-${id}`,
        duration: 4
      });
    }
  };

  // Log visual progress decoder based on terminal message strings
  const getJobProgressStep = () => {
    if (!selectedJob || jobLogs.length === 0) return 0;

    // Find last status
    const logsText = jobLogs.map(l => l.message.toLowerCase()).join(' ');

    if (logsLogsContains(logsText, 'hoàn thành toàn bộ') || logsLogsContains(logsText, 'completed successfully')) return 5;
    if (logsLogsContains(logsText, 'đọc nội dung') || logsLogsContains(logsText, 'reading target page')) return 4;
    if (logsLogsContains(logsText, 'tìm thấy link') || logsLogsContains(logsText, 'click vào') || logsLogsContains(logsText, 'clicked link')) return 3;
    if (logsLogsContains(logsText, 'gõ từ khóa') || logsLogsContains(logsText, 'enter') || logsLogsContains(logsText, 'typing keyword')) return 2;
    if (logsLogsContains(logsText, 'ip chiều đi') || logsLogsContains(logsText, 'truy cập trang chủ google') || logsLogsContains(logsText, 'outgoing ip')) return 1;

    return 0;
  };

  const logsLogsContains = (text, needle) => text.includes(needle);

  // Statistics Computations
  const totalCampaigns = campaigns.length;
  const activeCampaigns = campaigns.filter(c => c.status === 'active').length;
  const totalSuccessCount = campaigns.reduce((acc, c) => acc + (c.successCount || 0), 0);
  const totalFailCount = campaigns.reduce((acc, c) => acc + (c.failCount || 0), 0);
  const activeProxies = proxies.filter(p => p.status === 'active').length;

  // Columns Definitions
  const campaignColumns = [
    {
      title: 'Tên chiến dịch',
      dataIndex: 'name',
      key: 'name',
      render: (text, record) => (
        <div>
          <strong style={{ color: '#fff' }}>{text}</strong>
          <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Tên miền mục tiêu: {record.targetDomain}</div>
        </div>
      )
    },
    {
      title: 'Từ khóa',
      dataIndex: 'keyword',
      key: 'keyword',
      render: (keyword) => <Tag color="blue">{keyword}</Tag>
    },
    {
      title: 'Giới hạn quét',
      dataIndex: 'maxPageSearch',
      key: 'maxPageSearch',
      render: (val) => <Text>{val} Trang Google</Text>
    },
    {
      title: 'Thời gian Onsite',
      key: 'duration',
      render: (_, record) => <Text>{record.minDuration}s - {record.maxDuration}s</Text>
    },
    {
      title: 'Lượt chạy / Chỉ tiêu',
      key: 'quota',
      render: (_, record) => {
        return (
          <div>
            <strong>{record.successCount} ✅ / {record.failCount} ❌</strong>
            <span style={{ marginLeft: 8, color: 'var(--text-secondary)' }}>Giới hạn: {record.dailyQuota}</span>
          </div>
        );
      }
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (status, record) => (
        <Badge
          status={status === 'active' ? 'processing' : 'default'}
          text={
            <span style={{ color: status === 'active' ? 'var(--color-success)' : 'var(--text-secondary)' }}>
              {status === 'active' ? 'Đang hoạt động' : 'Tạm dừng'}
            </span>
          }
        />
      )
    },
    {
      title: 'Hành động',
      key: 'actions',
      render: (_, record) => (
        <Space size="middle">
          <Tooltip title={record.status === 'active' ? 'Tạm dừng chiến dịch' : 'Kích hoạt chiến dịch'}>
            <Button
              type="text"
              icon={record.status === 'active' ? <PauseCircleOutlined style={{ color: '#f59e0b' }} /> : <PlayCircleOutlined style={{ color: '#10b981' }} />}
              onClick={() => handleToggleCampaign(record._id)}
            />
          </Tooltip>

          <Tooltip title="Chạy thủ công ngay">
            <Button
              type="text"
              icon={<ThunderboltOutlined style={{ color: '#6366f1' }} />}
              onClick={() => handleManualTrigger(record._id)}
            />
          </Tooltip>

          <Button
            type="text"
            onClick={() => {
              setEditingCampaign(record);
              campaignForm.setFieldsValue(record);
              setIsCampaignModalOpen(true);
            }}
          >
            Sửa
          </Button>

          <Popconfirm
            title="Bạn có chắc chắn muốn xóa chiến dịch này không?"
            onConfirm={() => handleDeleteCampaign(record._id)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Button type="text" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      )
    }
  ];

  const proxyColumns = [
    {
      title: 'Địa chỉ Proxy',
      key: 'address',
      render: (_, record) => {
        const matchingRotator = rotatingStatus?.rotators?.find(r => r.currentIp === record.host && r.currentPort === record.port);
        return (
          <Space direction="vertical" size={0}>
            <strong style={{ color: '#fff' }}>{record.protocol}://{record.host}:{record.port}</strong>
            {record.isAutoCreated && (
              <Space size="small" style={{ marginTop: '4px' }}>
                <Tag color="purple" style={{ fontSize: '10px', margin: 0 }}>Tự động xoay</Tag>
                {matchingRotator && (
                  <Tag color="warning" style={{ fontSize: '10px', margin: 0 }}>
                    <ClockCircleOutlined /> Xoay sau {matchingRotator.timeChangeRemain}s
                  </Tag>
                )}
              </Space>
            )}
          </Space>
        );
      }
    },
    {
      title: 'Tài khoản Auth',
      dataIndex: 'username',
      key: 'username',
      render: (user) => user ? <Tag color="purple">{user}</Tag> : <Text style={{ color: 'var(--text-secondary)' }}>Không có</Text>
    },
    {
      title: 'Dùng lần cuối',
      dataIndex: 'lastUsedAt',
      key: 'lastUsedAt',
      render: (date) => date ? new Date(date).toLocaleString() : 'Chưa từng dùng'
    },
    {
      title: 'Lượt lỗi',
      dataIndex: 'failCount',
      key: 'failCount',
      render: (count) => count > 0 ? <Text type="danger">{count} lần liên tiếp</Text> : <Text style={{ color: 'var(--color-success)' }}>0</Text>
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (status) => {
        let color = 'cyan';
        let text = 'Hoạt động';
        if (status === 'active') { color = 'success'; text = 'Tốt'; }
        if (status === 'failed') { color = 'error'; text = 'Lỗi kết nối'; }
        if (status === 'testing') { color = 'warning'; text = 'Đang kiểm tra'; }
        return <Tag color={color}>{text}</Tag>;
      }
    },
    {
      title: 'Hành động',
      key: 'actions',
      render: (_, record) => (
        <Space size="middle">
          <Button
            type="primary"
            size="small"
            icon={<SyncOutlined />}
            onClick={() => handleTestProxy(record._id)}
            disabled={record.status === 'testing'}
          >
            Kiểm tra
          </Button>

          <Popconfirm
            title="Xóa proxy này?"
            onConfirm={() => handleDeleteProxy(record._id)}
            okText="Xóa"
            cancelText="Hủy"
          >
            <Button type="text" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      )
    }
  ];

  const jobColumns = [
    {
      title: 'Thời gian',
      key: 'time',
      render: (_, record) => (
        <span>{record.startedAt ? new Date(record.startedAt).toLocaleTimeString() : 'Đang chờ'}</span>
      )
    },
    {
      title: 'Tên chiến dịch',
      key: 'campaign',
      render: (_, record) => (
        <span>{record.campaignId?.name || 'Chiến dịch đã xóa'}</span>
      )
    },
    {
      title: 'IP Kết nối',
      key: 'proxy',
      render: (_, record) => (
        <Text style={{ fontSize: '12px' }}>
          {record.ipAddress ? record.ipAddress : (record.proxyId ? `${record.proxyId.host}:${record.proxyId.port}` : 'IP Máy chủ')}
        </Text>
      )
    },
    {
      title: 'Trang tìm kiếm',
      dataIndex: 'pagesSearched',
      key: 'pagesSearched',
      render: (p) => <Tag>Trang {p}</Tag>
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      render: (status) => {
        let tagColor = 'default';
        let text = 'Đang chờ';
        let icon = null;
        if (status === 'success') { tagColor = 'success'; icon = <CheckCircleOutlined />; text = 'Thành công'; }
        if (status === 'failed') { tagColor = 'error'; icon = <ExclamationCircleOutlined />; text = 'Lỗi'; }
        if (status === 'captcha_blocked') { tagColor = 'warning'; icon = <ExclamationCircleOutlined />; text = 'Bị chặn Captcha'; }
        if (status === 'running') { tagColor = 'processing'; icon = <SyncOutlined spin />; text = 'Đang chạy'; }
        return <Tag icon={icon} color={tagColor}>{text}</Tag>;
      }
    },
    {
      title: 'Hành động',
      key: 'actions',
      render: (_, record) => (
        <Space size="middle">
          <Button
            type="primary"
            size="small"
            icon={<CodeOutlined />}
            onClick={() => {
              setSelectedJob(record);
              setActiveTab('logs');
            }}
          >
            Theo dõi
          </Button>
          <Button
            type="primary"
            danger={record.status === 'failed' || record.status === 'captcha_blocked'}
            size="small"
            icon={<RetweetOutlined />}
            onClick={() => handleRotateProxy(record._id)}
          >
            Đổi Proxy & Chạy lại
          </Button>
        </Space>
      )
    }
  ];

  return (
    <Layout style={{ minHeight: '100vh', background: 'var(--bg-primary)' }}>
      {/* Premium Header */}
      <Header className="glass-panel" style={{ position: 'sticky', top: 0, zIndex: 100, width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: '70px', padding: '0 40px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', display: 'flex', alignItems: 'center', justifyItems: 'center', justifyContent: 'center', boxShadow: 'var(--glow-shadow)' }}>
            <ThunderboltOutlined style={{ fontSize: '20px', color: '#fff' }} />
          </div>
          <div>
            <Title level={4} style={{ margin: 0, color: '#fff', letterSpacing: '0.5px' }}>TRAFFIC-FLOW</Title>
            <span style={{ fontSize: '10px', color: 'var(--color-primary)', fontWeight: 'bold' }}>HỆ THỐNG GIẢ LẬP TRAFFIC SEO</span>
          </div>
        </div>


        <Menu
          mode="horizontal"
          selectedKeys={[activeTab]}
          onClick={({ key }) => setActiveTab(key)}
          ellipsis={false}
          style={{ flexGrow: 1, minWidth: '550px', display: 'flex', justifyContent: 'center' }}
          items={[
            { key: 'overview', icon: <FundOutlined />, label: 'Tổng quan & Giám sát' },
            { key: 'campaigns', icon: <DashboardOutlined />, label: 'Chiến dịch SEO' },
            { key: 'proxies', icon: <GlobalOutlined />, label: 'Hệ thống Proxy' },
            { key: 'logs', icon: <CodeOutlined />, label: 'Console thời gian thực' }
          ]}
        />

        <Space size="large">
          <Badge status="processing" text={<span style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>Hệ thống: <strong style={{ color: 'var(--color-success)' }}>Trực tuyến</strong></span>} />
          <Badge count={activeWorkerCount} style={{ backgroundColor: 'var(--color-primary)' }}>
            <Tag color="geekblue" style={{ margin: 0 }}>Luồng đang chạy</Tag>
          </Badge>
        </Space>
      </Header>

      {/* Main Content Body */}
      <Content style={{ padding: '40px 50px', maxWidth: '1400px', width: '100%', margin: '0 auto' }}>

        {/* Dynamic Analytics Stats cards */}
        <Row gutter={[24, 24]} style={{ marginBottom: '32px' }}>
          <Col xs={24} sm={8} lg={4}>
            <Card className="glass-panel" bordered={false}>
              <Statistic
                title="Chiến dịch đang bật"
                value={activeCampaigns}
                suffix={`/ ${totalCampaigns}`}
                valueStyle={{ color: '#fff' }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={8} lg={5}>
            <Card className="glass-panel" bordered={false}>
              <Statistic
                title="Click thành công hôm nay"
                value={totalSuccessCount}
                valueStyle={{ color: 'var(--color-success)' }}
                prefix="🎉"
              />
            </Card>
          </Col>
          <Col xs={24} sm={8} lg={5}>
            <Card className="glass-panel" bordered={false}>
              <Statistic
                title="Số lượt lỗi / Bị chặn"
                value={totalFailCount}
                valueStyle={{ color: 'var(--color-error)' }}
                prefix="⚠️"
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} lg={5}>
            <Card className="glass-panel" bordered={false}>
              <Statistic
                title="Proxy hoạt động tốt"
                value={activeProxies}
                suffix={`/ ${proxies.length}`}
                valueStyle={{ color: '#8b5cf6' }}
              />
            </Card>
          </Col>
          <Col xs={24} sm={12} lg={5}>
            <Card className="glass-panel" bordered={false}>
              <Statistic
                title="Số luồng song song"
                value={activeWorkerCount}
                suffix="/ 2"
                valueStyle={{ color: 'var(--color-warning)' }}
                prefix={<SyncOutlined spin={activeWorkerCount > 0} />}
              />
            </Card>
          </Col>
        </Row>

        {/* Tab views routing */}
        {activeTab === 'overview' && (
          <Space direction="vertical" size="large" style={{ width: '100%' }}>
            {/* Click Success Chart Card */}
            <Card
              className="glass-panel"
              title={
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                  <span style={{ color: '#fff' }}>Thống kê click thành công theo giờ (Hôm nay)</span>
                  <Button type="text" size="small" icon={<SyncOutlined />} onClick={fetchHourlyStats} style={{ color: 'var(--text-secondary)' }}>Làm mới</Button>
                </div>
              }
              bordered={false}
            >
              <HourlyClicksChart data={hourlyStats} />
            </Card>

            {/* Live Bot Grid */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <div>
                  <Title level={3} style={{ color: '#fff', margin: 0 }}>Bản đồ luồng Bot đang chạy (Live Bot Grid)</Title>
                  <Text type="secondary">Theo dõi các luồng Puppeteer đang chạy song song và tương tác trực tiếp với các bot bị lỗi.</Text>
                </div>
                <Space size="middle" align="center">
                  <Button
                    type="primary"
                    danger
                    icon={<PauseCircleOutlined />}
                    onClick={handlePauseAllJobs}
                    style={{ boxShadow: '0 0 10px rgba(239, 68, 68, 0.2)' }}
                  >
                    Tạm dừng tất cả các luồng
                  </Button>
                  <Button
                    type="primary"
                    danger
                    icon={<RetweetOutlined />}
                    onClick={handleRotateAllProxies}
                    style={{ boxShadow: '0 0 10px rgba(239, 68, 68, 0.2)' }}
                  >
                    Đổi Proxy & Chạy lại các bot lỗi
                  </Button>
                  <Badge count={activeNodes.filter(n => n.status === 'running').length} style={{ backgroundColor: 'var(--color-primary)' }}>
                    <Tag color="geekblue" style={{ margin: 0, fontSize: '13px', padding: '4px 8px' }}>Tổng số luồng active: {activeNodes.filter(n => n.status === 'running').length}</Tag>
                  </Badge>
                </Space>
              </div>

              {activeNodes.length === 0 ? (
                <Card className="glass-panel" style={{ textAlign: 'center', padding: '40px 0' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '15px' }}>
                    Chưa có luồng bot nào hoạt động. Hãy qua tab <strong>Chiến dịch SEO</strong> để bật chiến dịch hoặc khởi chạy thủ công.
                  </div>
                </Card>
              ) : (
                <>
                  <Row gutter={[16, 16]}>
                    {activeNodes.slice((gridPage - 1) * gridPageSize, gridPage * gridPageSize).map(node => {
                      const isFailed = node.status === 'failed' || node.status === 'captcha_blocked' || node.botState === 'failed';
                      const isSuccess = node.status === 'success';
                      const isOnsite = node.botState && node.botState.startsWith('onsite:');
                      const isCaptcha = node.botState === 'captcha';

                      let cardBorderColor = 'rgba(255, 255, 255, 0.08)';
                      let tagColor = 'blue';
                      let tagText = 'Đang chạy';
                      let tagIcon = <SyncOutlined spin />;

                      if (isOnsite) {
                        cardBorderColor = 'rgba(16, 185, 129, 0.4)';
                        tagColor = 'success';
                        const seconds = node.botState.split(':')[1] || '30';
                        tagText = `Onsite cuộn trang (${seconds}s)`;
                        tagIcon = <ClockCircleOutlined />;
                      } else if (isCaptcha) {
                        cardBorderColor = 'rgba(245, 158, 11, 0.4)';
                        tagColor = 'warning';
                        tagText = 'Đang giải CAPTCHA';
                        tagIcon = <SyncOutlined spin />;
                      } else if (isFailed) {
                        cardBorderColor = 'rgba(239, 68, 68, 0.4)';
                        tagColor = 'error';
                        tagText = 'Lỗi luồng / Proxy chết';
                        tagIcon = <ExclamationCircleOutlined />;
                      } else if (isSuccess) {
                        cardBorderColor = 'rgba(16, 185, 129, 0.15)';
                        tagColor = 'cyan';
                        tagText = 'Thành công';
                        tagIcon = <CheckCircleOutlined />;
                      } else if (node.botState === 'searching') {
                        cardBorderColor = 'rgba(99, 102, 241, 0.3)';
                        tagColor = 'processing';
                        tagText = 'Đang tìm kiếm Google';
                        tagIcon = <SyncOutlined spin />;
                      } else if (node.botState === 'launching' || node.botState === 'network') {
                        cardBorderColor = 'rgba(99, 102, 241, 0.2)';
                        tagColor = 'purple';
                        tagText = 'Đang khởi chạy & kết nối';
                        tagIcon = <SyncOutlined spin />;
                      }

                      return (
                        <Col xs={24} sm={12} md={8} lg={6} key={node.jobId}>
                          <Card
                            className="glass-panel"
                            style={{
                              border: `1px solid ${cardBorderColor}`,
                              boxShadow: isOnsite ? '0 0 15px rgba(16, 185, 129, 0.1)' : (isFailed ? '0 0 15px rgba(239, 68, 68, 0.1)' : 'none'),
                              height: '100%',
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-between'
                            }}
                            bodyStyle={{ padding: '16px', display: 'flex', flexDirection: 'column', height: '100%', justifyContent: 'space-between' }}
                          >
                            <div>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                                <strong style={{ color: '#fff', fontSize: '14px' }}>Bot #{node.jobId.slice(-8)}</strong>
                                <Tag icon={tagIcon} color={tagColor} style={{ margin: 0 }}>{tagText}</Tag>
                              </div>

                              <div style={{ fontSize: '12px', lineHeight: '1.8', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                                <div><span style={{ color: '#fff', fontWeight: '500' }}>Chiến dịch:</span> {node.campaignName}</div>
                                <div><span style={{ color: '#fff', fontWeight: '500' }}>Từ khóa:</span> <Text copyable style={{ color: 'var(--color-primary)' }}>{node.keyword}</Text></div>
                                <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={node.targetDomain}>
                                  <span style={{ color: '#fff', fontWeight: '500' }}>Đích:</span> {node.targetDomain}
                                </div>
                                <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={node.proxy}>
                                  <span style={{ color: '#fff', fontWeight: '500' }}>Proxy IP:</span> <Tag color="geekblue" style={{ fontSize: '10px', padding: '0 4px', margin: 0 }}>{node.proxy}</Tag>
                                </div>
                              </div>

                              <div
                                style={{
                                  background: 'rgba(0, 0, 0, 0.2)',
                                  padding: '8px 12px',
                                  borderRadius: '6px',
                                  fontSize: '11px',
                                  fontFamily: 'JetBrains Mono, monospace',
                                  minHeight: '52px',
                                  maxHeight: '52px',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  color: isFailed ? 'var(--color-error)' : (isSuccess ? 'var(--color-success)' : 'var(--text-secondary)'),
                                  borderLeft: `2px solid ${isFailed ? 'var(--color-error)' : (isSuccess ? 'var(--color-success)' : 'var(--color-primary)')}`,
                                  marginBottom: '16px'
                                }}
                                title={node.message}
                              >
                                &gt; {node.message || 'Đang khởi chạy luồng...'}
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: '8px', width: '100%', marginTop: 'auto' }}>
                              <Button
                                type="primary"
                                danger={isFailed}
                                size="small"
                                icon={<RetweetOutlined />}
                                style={{ flex: 1, fontSize: '12px' }}
                                onClick={() => handleRotateProxy(node.jobId)}
                              >
                                Đổi Proxy & Chạy lại
                              </Button>
                              <Button
                                type="default"
                                size="small"
                                icon={<CodeOutlined />}
                                style={{ flex: 1, fontSize: '12px', background: 'rgba(255,255,255,0.03)', color: '#fff' }}
                                onClick={() => {
                                  const foundJob = jobs.find(j => j._id === node.jobId);
                                  if (foundJob) {
                                    setSelectedJob(foundJob);
                                  } else {
                                    setSelectedJob({
                                      _id: node.jobId,
                                      campaignId: { name: node.campaignName, keyword: node.keyword }
                                    });
                                  }
                                  setActiveTab('logs');
                                }}
                              >
                                Xem Console
                              </Button>
                            </div>
                          </Card>
                        </Col>
                      );
                    })}
                  </Row>

                  {activeNodes.length > gridPageSize && (
                    <div style={{ display: 'flex', justifyContent: 'center', marginTop: '24px' }}>
                      <Pagination
                        current={gridPage}
                        pageSize={gridPageSize}
                        total={activeNodes.length}
                        onChange={(page) => setGridPage(page)}
                        showSizeChanger={false}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
          </Space>
        )}

        {activeTab === 'campaigns' && (
          <Space direction="vertical" size="large" style={{ width: '100%' }}>
            {/* Header and buttons */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <Title level={3} style={{ color: '#fff', margin: 0 }}>Cấu hình chiến dịch giả lập SEO</Title>
                <Text type="secondary">Cài đặt các từ khóa cần tìm trên Google, tên miền cần click và mục tiêu lượt truy cập hàng ngày.</Text>
              </div>
              <Button
                type="primary"
                className="btn-glow"
                icon={<PlusOutlined />}
                onClick={() => {
                  setEditingCampaign(null);
                  campaignForm.resetFields();
                  setIsCampaignModalOpen(true);
                }}
              >
                Tạo chiến dịch mới
              </Button>
            </div>

            {/* Campaign Table */}
            <Card className="glass-panel" bodyStyle={{ padding: 0 }}>
              <Table
                dataSource={campaigns}
                columns={campaignColumns}
                rowKey="_id"
                pagination={{ pageSize: 8 }}
              />
            </Card>

            {/* Recent execution runs history */}
            <div style={{ marginTop: '24px' }}>
              <Title level={4} style={{ color: '#fff', marginBottom: '16px' }}>Lịch sử chạy gần đây</Title>
              <Card className="glass-panel" bodyStyle={{ padding: 0 }}>
                <Table
                  dataSource={jobs}
                  columns={jobColumns}
                  rowKey="_id"
                  pagination={{ pageSize: 6 }}
                />
              </Card>
            </div>
          </Space>
        )}

        {activeTab === 'proxies' && (
          <Space direction="vertical" size="large" style={{ width: '100%' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <Title level={3} style={{ color: '#fff', margin: 0 }}>Quản lý hệ thống Proxy</Title>
                <Text type="secondary">Nhập các địa chỉ Proxy dân cư xoay vòng để giả lập nhiều địa chỉ IP thật của Việt Nam.</Text>
              </div>
              <Button
                type="primary"
                className="btn-glow"
                icon={<PlusOutlined />}
                onClick={() => setIsProxyModalOpen(true)}
              >
                Nhập danh sách Proxy
              </Button>
            </div>

            {/* Auto Rotating Proxy Status Panel */}
            {rotatingStatus && rotatingStatus.enabled && Array.isArray(rotatingStatus.rotators) && rotatingStatus.rotators.length > 0 && (
              <div style={{ marginBottom: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {rotatingStatus.rotators.map((r) => {
                  let tagColor = 'success';
                  let tagText = 'Đang hoạt động';
                  let spin = false;

                  if (r.isTesting) {
                    tagColor = 'warning';
                    tagText = 'Đang kiểm tra kết nối...';
                    spin = true;
                  } else if (!r.success) {
                    tagColor = 'error';
                    tagText = 'Lỗi API';
                  } else if (!r.testSuccess) {
                    tagColor = 'error';
                    tagText = 'Lỗi kết nối IP';
                  }

                  return (
                    <Card
                      key={r.index}
                      className="glass-panel"
                      style={{
                        background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.1) 0%, rgba(139, 92, 246, 0.1) 100%)',
                        border: `1px solid ${r.testSuccess && !r.isTesting ? 'rgba(139, 92, 246, 0.25)' : 'rgba(239, 68, 68, 0.3)'}`,
                        boxShadow: 'var(--glow-shadow)'
                      }}
                    >
                      <Row align="middle" gutter={[24, 16]}>
                        <Col xs={24} md={6}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <div style={{ width: '48px', height: '48px', borderRadius: '12px', background: 'linear-gradient(135deg, #8b5cf6 0%, #d946ef 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <RetweetOutlined style={{ fontSize: '24px', color: '#fff' }} />
                            </div>
                            <div>
                              <Title level={4} style={{ color: '#fff', margin: 0 }}>Proxy Xoay #{r.index + 1}</Title>
                              <Tag color={tagColor}>{tagText}</Tag>
                            </div>
                          </div>
                        </Col>

                        <Col xs={12} md={6}>
                          <Statistic
                            title={<span style={{ color: 'var(--text-secondary)' }}>Địa chỉ IP hiện tại</span>}
                            value={r.currentIp ? `${r.currentIp}:${r.currentPort}` : 'Đang lấy IP...'}
                            valueStyle={{ color: '#fff', fontSize: '18px', fontWeight: 'bold' }}
                          />
                        </Col>

                        <Col xs={12} md={6}>
                          <Statistic
                            title={<span style={{ color: 'var(--text-secondary)' }}>Đổi IP tiếp theo trong</span>}
                            value={r.timeChangeRemain}
                            suffix="giây"
                            valueStyle={{ color: 'var(--color-warning)', fontSize: '20px', fontWeight: 'bold' }}
                            prefix={<ClockCircleOutlined />}
                          />
                        </Col>

                        <Col xs={24} md={6} style={{ textAlign: 'right' }}>
                          <Space direction="vertical" size="small" style={{ width: '100%' }}>
                            <Button
                              type="primary"
                              className="btn-glow"
                              icon={<SyncOutlined spin={spin} />}
                              onClick={() => handleForceRotateProxy(r.index)}
                              disabled={spin || (r.timeChangeRemain > 0 && r.timeChangeRemain > (r.planTimeOfChange - 10))}
                              style={{ width: '100%', background: 'linear-gradient(135deg, #8b5cf6 0%, #6366f1 100%)', border: 'none' }}
                            >
                              Đổi IP Ngay
                            </Button>
                            <Text type="secondary" style={{ fontSize: '11px', display: 'block', textAlign: 'center' }}>
                              Lần lấy cuối: {r.lastFetched ? new Date(r.lastFetched).toLocaleTimeString() : 'Chưa có'}
                            </Text>
                          </Space>
                        </Col>
                      </Row>
                    </Card>
                  );
                })}
              </div>
            )}

            {rotatingStatus && !rotatingStatus.enabled && (
              <Card
                className="glass-panel"
                style={{
                  background: 'rgba(255, 255, 255, 0.01)',
                  border: '1px solid rgba(255, 255, 255, 0.05)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                  <ExclamationCircleOutlined style={{ fontSize: '24px', color: 'var(--text-secondary)' }} />
                  <div>
                    <strong style={{ color: '#fff', display: 'block' }}>Chưa cấu hình tự động xoay Proxy</strong>
                    <span style={{ color: 'var(--text-secondary)', fontSize: '13px' }}>
                      Thêm cấu hình <code>PROXY_ROTATION_API_URLS</code> trong file <code>.env</code> của backend (phân tách nhiều link bằng dấu phẩy) để kích hoạt tính năng tự động xoay IP và lấy proxy tự động.
                    </span>
                  </div>
                </div>
              </Card>
            )}

            <Card className="glass-panel" bodyStyle={{ padding: 0 }}>
              <Table
                dataSource={proxies}
                columns={proxyColumns}
                rowKey="_id"
                pagination={{ pageSize: 10 }}
              />
            </Card>
          </Space>
        )}

        {activeTab === 'logs' && (
          <Row gutter={[24, 24]}>
            {/* Left panel: job select list */}
            <Col xs={24} md={8}>
              <Title level={3} style={{ color: '#fff', marginBottom: '16px' }}>Danh sách lượt chạy</Title>
              <Card className="glass-panel" style={{ height: '500px', overflowY: 'auto' }} bodyStyle={{ padding: '12px' }}>
                {jobs.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-secondary)' }}>
                    Chưa có lượt chạy nào được ghi nhận.
                  </div>
                ) : (
                  <Space direction="vertical" style={{ width: '100%' }} size="small">
                    {jobs.map(j => {
                      const isSelected = selectedJob?._id === j._id;
                      return (
                        <div
                          key={j._id}
                          onClick={() => setSelectedJob(j)}
                          style={{
                            padding: '12px',
                            borderRadius: '8px',
                            background: isSelected ? 'rgba(99, 102, 241, 0.15)' : 'rgba(255, 255, 255, 0.02)',
                            border: `1px solid ${isSelected ? 'var(--color-primary)' : 'rgba(255, 255, 255, 0.05)'}`,
                            cursor: 'pointer',
                            transition: 'all 0.2s'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                            <strong style={{ color: isSelected ? '#fff' : 'var(--text-primary)' }}>
                              {j.campaignId?.name || 'Chiến dịch đã xóa'}
                            </strong>
                            <Tag size="small" color={
                              j.status === 'success' ? 'success' :
                                j.status === 'running' ? 'processing' : 'error'
                            }>
                              {j.status === 'success' ? 'Thành công' : j.status === 'running' ? 'Đang chạy' : 'Lỗi'}
                            </Tag>
                          </div>
                          <div style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                            IP: {j.ipAddress || 'Chờ cấp IP'} | {j.startedAt ? new Date(j.startedAt).toLocaleTimeString() : 'Khởi tạo'}
                          </div>
                        </div>
                      );
                    })}
                  </Space>
                )}
              </Card>
            </Col>

            {/* Right panel: Terminal logs viewer */}
            <Col xs={24} md={16}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <div>
                  <Title level={3} style={{ color: '#fff', margin: 0 }}>Console Logs thời gian thực</Title>
                  {selectedJob ? (
                    <Text type="secondary">
                      Tác vụ của chiến dịch: <strong style={{ color: '#fff' }}>{selectedJob.campaignId?.name}</strong> (Từ khóa: "{selectedJob.campaignId?.keyword}")
                    </Text>
                  ) : (
                    <Text type="secondary">Vui lòng chọn một lượt chạy từ danh sách bên trái để kiểm tra logs.</Text>
                  )}
                </div>
                {selectedJob && (
                  <Space>
                    <Button
                      type="primary"
                      danger={selectedJob.status === 'failed' || selectedJob.status === 'captcha_blocked'}
                      size="small"
                      icon={<RetweetOutlined />}
                      onClick={() => handleRotateProxy(selectedJob._id)}
                    >
                      Đổi Proxy & Chạy lại
                    </Button>
                    <Button
                      type="text"
                      icon={<ClearOutlined />}
                      style={{ color: 'var(--text-secondary)' }}
                      onClick={() => setJobLogs([])}
                    >
                      Xóa màn hình
                    </Button>
                  </Space>
                )}
              </div>

              {/* Progress Steps visual indicators */}
              {selectedJob && (
                <Card className="glass-panel" style={{ marginBottom: '16px', padding: '8px 12px' }} bodyStyle={{ padding: 0 }}>
                  <Row justify="space-around" align="middle" style={{ textAlign: 'center' }}>
                    {[
                      { step: 1, title: 'Thiết lập mạng' },
                      { step: 2, title: 'Tìm từ khóa' },
                      { step: 3, title: 'Tìm & Click Link' },
                      { step: 4, title: 'Đọc nội dung' },
                      { step: 5, title: 'Hoàn thành' }
                    ].map((s) => {
                      const curStep = getJobProgressStep();
                      let statusStyle = { color: 'var(--text-secondary)' };
                      let dotColor = 'rgba(255, 255, 255, 0.15)';

                      if (curStep >= s.step) {
                        statusStyle = { color: 'var(--color-success)', fontWeight: 'bold' };
                        dotColor = 'var(--color-success)';
                      } else if (curStep === s.step - 1 && selectedJob.status === 'running') {
                        statusStyle = { color: 'var(--color-warning)', fontWeight: 'bold' };
                        dotColor = 'var(--color-warning)';
                      } else if (selectedJob.status === 'failed' || selectedJob.status === 'captcha_blocked') {
                        if (curStep === s.step - 1) {
                          statusStyle = { color: 'var(--color-error)', fontWeight: 'bold' };
                          dotColor = 'var(--color-error)';
                        }
                      }

                      return (
                        <Col key={s.step} span={4}>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                            <div style={{ width: '12px', height: '12px', borderRadius: '50%', background: dotColor, boxShadow: dotColor !== 'rgba(255, 255, 255, 0.15)' ? `0 0 10px ${dotColor}` : 'none', transition: 'all 0.5s' }} />
                            <span style={{ fontSize: '11px', ...statusStyle }}>{s.title}</span>
                          </div>
                        </Col>
                      );
                    })}
                  </Row>
                </Card>
              )}

              {/* Terminal View */}
              <div className="terminal-container" style={{ height: '430px' }}>
                <div className="terminal-header">
                  <div className="terminal-dots">
                    <div className="terminal-dot red" />
                    <div className="terminal-dot yellow" />
                    <div className="terminal-dot green" />
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>
                    console_feed_stream - {selectedJob?._id ? `Job ID: ...${selectedJob._id.slice(-8)}` : 'Chưa kết nối Job'}
                  </span>
                  <div style={{ width: '40px' }} />
                </div>

                <div className="terminal-body" style={{ height: '380px' }}>
                  {jobLogs.length === 0 ? (
                    <div style={{ color: 'rgba(255, 255, 255, 0.25)', textAlign: 'center', paddingTop: '100px' }}>
                      &gt;_ Hệ thống rảnh. Đang chờ kích hoạt hoặc hãy chọn một lượt chạy.
                    </div>
                  ) : (
                    jobLogs.map((log, index) => {
                      let color = '#a7f3d0'; // emerald-200 (info)
                      if (log.level === 'success') color = '#34d399'; // emerald-400
                      if (log.level === 'warning') color = '#fbbf24'; // amber-400
                      if (log.level === 'error') color = '#f87171'; // red-400

                      return (
                        <div key={index} style={{ marginBottom: '6px', wordBreak: 'break-all' }}>
                          <span style={{ color: 'rgba(255, 255, 255, 0.25)', marginRight: '8px' }}>
                            [{new Date(log.timestamp).toLocaleTimeString()}]
                          </span>
                          <span style={{ color }}>{log.message}</span>
                        </div>
                      );
                    })
                  )}
                  <div ref={terminalEndRef} />
                </div>
              </div>
            </Col>
          </Row>
        )}

      </Content>

      {/* Campaign Create/Edit Modal */}
      <Modal
        title={editingCampaign ? 'Sửa cấu hình chiến dịch SEO' : 'Tạo chiến dịch SEO mới'}
        open={isCampaignModalOpen}
        onCancel={() => {
          setIsCampaignModalOpen(false);
          setEditingCampaign(null);
          campaignForm.resetFields();
        }}
        onOk={() => campaignForm.submit()}
        okText="Lưu cấu hình"
        cancelText="Hủy"
      >
        <Form
          form={campaignForm}
          layout="vertical"
          onFinish={handleCreateOrUpdateCampaign}
          initialValues={{
            maxPageSearch: 5,
            minDuration: 30,
            maxDuration: 60,
            dailyQuota: 10
          }}
        >
          <Form.Item
            name="name"
            label="Tên chiến dịch"
            rules={[{ required: true, message: 'Vui lòng nhập tên chiến dịch!' }]}
          >
            <Input placeholder="Ví dụ: Click Traffic VuaQuiz" />
          </Form.Item>

          <Row gutter={16}>
            <Col span={12}>
              <Form.Item
                name="keyword"
                label="Từ khóa tìm kiếm"
                rules={[{ required: true, message: 'Vui lòng nhập từ khóa Google!' }]}
              >
                <Input placeholder="Ví dụ: vuaquiz" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item
                name="targetDomain"
                label="Tên miền mục tiêu (Mỗi dòng một link)"
                rules={[{ required: true, message: 'Vui lòng nhập tên miền mục tiêu!' }]}
              >
                <Input.TextArea rows={3} placeholder="Ví dụ:&#10;vuaquiz.com&#10;vuaquiz.com/danh-sach-de-thi" />
              </Form.Item>
            </Col>
          </Row>

          <Row gutter={16}>
            <Col span={8}>
              <Form.Item
                name="maxPageSearch"
                label="Trang quét tối đa"
                rules={[{ required: true }]}
              >
                <InputNumber min={1} max={10} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                name="minDuration"
                label="Onsite tối thiểu (s)"
                rules={[{ required: true }]}
              >
                <InputNumber min={5} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={8}>
              <Form.Item
                name="maxDuration"
                label="Onsite tối đa (s)"
                rules={[{ required: true }]}
              >
                <InputNumber min={5} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item
            name="dailyQuota"
            label="Chỉ tiêu click mỗi ngày"
            rules={[{ required: true }]}
          >
            <InputNumber min={1} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Import Proxies Modal */}
      <Modal
        title="Nhập danh sách Proxy hàng loạt"
        open={isProxyModalOpen}
        onCancel={() => setIsProxyModalOpen(false)}
        onOk={() => proxyForm.submit()}
        okText="Nhập Proxy"
        cancelText="Hủy"
      >
        <Form
          form={proxyForm}
          layout="vertical"
          onFinish={handleBulkAddProxies}
          initialValues={{ protocol: 'http' }}
        >
          <Form.Item name="protocol" label="Giao thức mặc định">
            <Menu
              mode="horizontal"
              selectedKeys={[proxyForm.getFieldValue('protocol') || 'http']}
              onClick={({ key }) => proxyForm.setFieldValue('protocol', key)}
              items={[
                { key: 'http', label: 'HTTP' },
                { key: 'https', label: 'HTTPS' },
                { key: 'socks4', label: 'SOCKS4' },
                { key: 'socks5', label: 'SOCKS5' }
              ]}
            />
          </Form.Item>

          <Form.Item
            name="proxyText"
            label="Dữ liệu Proxy (Mỗi dòng 1 địa chỉ)"
            rules={[{ required: true, message: 'Vui lòng nhập danh sách proxy!' }]}
          >
            <Input.TextArea
              rows={8}
              placeholder={`Các định dạng hỗ trợ:
- host:port
- host:port:user:pass
- user:pass@host:port

Ví dụ:
103.155.22.41:8080
103.155.22.42:8080:admin:secret123`}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Footer style={{ textAlign: 'center', background: 'var(--bg-primary)', borderTop: '1px solid var(--border-color)', padding: '24px', color: 'var(--text-secondary)' }}>
        SEO Traffic Simulator Dashboard &copy; 2026. Phát triển cho các chiến dịch tối ưu hóa tìm kiếm SEO.
      </Footer>
    </Layout>
  );
}
